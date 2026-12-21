package com.morakmorak.overlay

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.media.MediaMetadataRetriever
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import java.io.File
import java.util.concurrent.Executors

/**
 * 첨부 캐시·미리보기 디코딩.
 *
 * 사진·영상은 외부 앱으로 넘기지 않고 앱 안에서 바로 보여준다.
 * 원본 바이트는 인증 다운로드([Auth.downloadAttachment])로 받아
 * 앱 전용 캐시(cacheDir/attachments)에 한 번만 저장하고,
 * 기록 탭 썸네일·말풍선·크게 보기가 같은 파일을 나눠 쓴다.
 * PDF·txt도 같은 캐시를 쓰되 여는 방식은 기존 외부 앱 그대로다.
 */
object AttachmentCache {

    /** 내려받은 첨부 원본이 모이는 폴더. ApkProvider가 같은 경로를 연다. */
    fun dir(ctx: Context): File =
        File(ctx.cacheDir, "attachments").apply { mkdirs() }

    /** 첨부 하나의 캐시 파일. id·파일 이름을 정리해 폴더 밖으로 못 나간다. */
    fun fileFor(ctx: Context, meta: AttachmentMeta): File = File(
        dir(ctx),
        "${AttachmentLogic.sanitizeId(meta.id)}-" +
            AttachmentLogic.sanitizeFileName(meta.fileName),
    )

    /**
     * 캐시에 있으면 그대로, 없으면 인증 다운로드해 검증 후 저장한다.
     * 백그라운드 스레드에서 호출할 것. 실패하면 예외를 던진다
     * (서버 오류는 [Auth.ApiException], 형식 불일치는 unsupported_file_type).
     */
    fun ensureDownloaded(ctx: Context, meta: AttachmentMeta): File {
        val file = fileFor(ctx, meta)
        if (isUsable(file, meta)) return file
        val (bytes, responseMime) = Auth.downloadAttachment(ctx, meta.id)
        val mime = AttachmentLogic.normalizeMime(responseMime)
            ?.takeIf { it in AttachmentLogic.allowedMimeTypes }
            ?: AttachmentLogic.normalizeMime(meta.mimeType)
            ?: "application/octet-stream"
        val checked = AttachmentLogic.validate(
            meta.fileName, mime, bytes.size.toLong(),
        )
        if (!checked.ok) throw Auth.ApiException("unsupported_file_type")
        writeAtomically(file, bytes)
        return file
    }

    /**
     * 내가 방금 보낸 첨부의 원본을 캐시에 넣어 둔다.
     * 기록 탭·말풍선이 다시 내려받지 않고 바로 썸네일을 만든다.
     */
    fun storeBytes(ctx: Context, meta: AttachmentMeta, bytes: ByteArray) {
        if (bytes.isEmpty() || bytes.size > AttachmentLogic.MAX_BYTES) return
        val checked = AttachmentLogic.validate(
            meta.fileName, meta.mimeType, bytes.size.toLong(),
        )
        if (!checked.ok) return
        runCatching { writeAtomically(fileFor(ctx, meta), bytes) }
    }

    private fun isUsable(file: File, meta: AttachmentMeta): Boolean {
        if (!file.isFile) return false
        val length = file.length()
        if (length <= 0L || length > AttachmentLogic.MAX_BYTES) return false
        // 서버가 알려준 크기와 다르면 잘린 파일로 보고 다시 받는다.
        if (meta.sizeBytes > 0L && length != meta.sizeBytes) return false
        return AttachmentLogic.validate(
            meta.fileName, meta.mimeType, length,
        ).ok
    }

    /**
     * 로그아웃 정리: 내려받은 첨부 원본 캐시를 전부 지운다.
     * 상대가 보낸 파일이 다음 계정/사용자에게 남지 않게 한다.
     * 썸네일 메모리 캐시도 함께 비운다.
     */
    fun clearAll(ctx: Context) {
        runCatching {
            dir(ctx).listFiles()?.forEach { file ->
                runCatching { file.delete() }
            }
        }
        AttachmentThumbnails.clearMemory()
    }

    /** 임시 파일에 먼저 쓰고 바꿔치기해, 중간에 끊겨도 반쪽 파일이 남지 않는다. */
    private fun writeAtomically(file: File, bytes: ByteArray) {
        val tmp = File(file.parentFile, file.name + ".part")
        tmp.writeBytes(bytes)
        if (!tmp.renameTo(file)) {
            file.writeBytes(bytes)
            tmp.delete()
        }
    }
}

/**
 * 사진·영상 썸네일 로더. 메모리 캐시(LruCache) + 디스크 캐시 원본에서
 * 샘플링 디코딩하고, 같은 첨부를 여러 곳(기록·말풍선)이 동시에
 * 요청하면 다운로드·디코딩을 한 번만 한다.
 */
object AttachmentThumbnails {

    /** 메모리 캐시 상한. 썸네일 몇 장 분량만 들고 있는다. */
    private const val MEMORY_CACHE_KB: Int = 8 * 1024

    /** 실패한 첨부를 이 시간 동안은 다시 받지 않는다(기록을 열 때마다 재시도 방지). */
    private const val FAILURE_COOLDOWN_MS: Long = 60_000L

    private val mainHandler = Handler(Looper.getMainLooper())
    private val executor = Executors.newFixedThreadPool(3) { runnable ->
        Thread(runnable, "attachment-thumb").apply { isDaemon = true }
    }

    private val memory = object : LruCache<String, Bitmap>(MEMORY_CACHE_KB) {
        override fun sizeOf(key: String, value: Bitmap): Int =
            maxOf(1, value.byteCount / 1024)
    }

    /** key -> 기다리는 콜백들. 메인 스레드에서만 만진다. */
    private val inFlight = mutableMapOf<String, MutableList<(Bitmap?) -> Unit>>()
    private val failedAt = mutableMapOf<String, Long>()

    private fun keyOf(meta: AttachmentMeta, maxDim: Int): String =
        "${AttachmentLogic.sanitizeId(meta.id)}@$maxDim"

    /** 로그아웃 정리: 메모리 썸네일·실패 기록을 비운다. */
    fun clearMemory() {
        memory.evictAll()
        failedAt.clear()
    }

    /**
     * 썸네일을 비동기로 불러온다. 콜백은 메인 스레드에서 불리며
     * 실패하면 null이 온다(호출 쪽은 아이콘 자리표시를 그대로 둔다).
     * 로그인 전이면 다운로드가 실패하므로 자리표시만 남는다.
     */
    fun load(
        ctx: Context,
        meta: AttachmentMeta,
        maxDim: Int,
        callback: (Bitmap?) -> Unit,
    ) {
        if (!AttachmentLogic.hasPreview(meta.mimeType)) {
            callback(null)
            return
        }
        val key = keyOf(meta, maxDim)
        memory.get(key)?.let {
            callback(it)
            return
        }
        val failed = failedAt[key]
        if (failed != null &&
            System.currentTimeMillis() - failed < FAILURE_COOLDOWN_MS
        ) {
            callback(null)
            return
        }
        val waiting = inFlight[key]
        if (waiting != null) {
            waiting.add(callback)
            return
        }
        inFlight[key] = mutableListOf(callback)
        val appCtx = ctx.applicationContext
        executor.execute {
            val bitmap = runCatching {
                val file = AttachmentCache.ensureDownloaded(appCtx, meta)
                decodePreview(file, meta.mimeType, maxDim)
            }.getOrNull()
            mainHandler.post {
                val callbacks = inFlight.remove(key).orEmpty()
                if (bitmap != null) {
                    memory.put(key, bitmap)
                    failedAt.remove(key)
                } else {
                    failedAt[key] = System.currentTimeMillis()
                }
                callbacks.forEach { it(bitmap) }
            }
        }
    }

    /**
     * 원본 파일에서 미리보기 비트맵을 만든다(백그라운드 전용).
     * 사진은 샘플링 디코딩 + EXIF 회전, 영상은 첫 프레임 추출.
     * GIF는 첫 프레임만 나온다(움직이는 미리보기는 만들지 않는다).
     */
    fun decodePreview(file: File, mimeType: String, maxDim: Int): Bitmap? =
        when {
            AttachmentLogic.isImage(mimeType) -> decodeImage(file, maxDim)
            AttachmentLogic.isVideo(mimeType) -> decodeVideoFrame(file, maxDim)
            else -> null
        }

    /** 사진 디코딩: 긴 변이 [maxDim] 근처가 되게 샘플링하고 EXIF 방향을 맞춘다. */
    fun decodeImage(file: File, maxDim: Int): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.absolutePath, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        val options = BitmapFactory.Options().apply {
            inSampleSize = AttachmentPreviewLogic.sampleSizeFor(
                bounds.outWidth, bounds.outHeight, maxDim,
            )
        }
        val decoded = BitmapFactory.decodeFile(file.absolutePath, options)
            ?: return null
        return applyExifOrientation(file, decoded)
    }

    private fun applyExifOrientation(file: File, bitmap: Bitmap): Bitmap {
        val orientation = runCatching {
            ExifInterface(file.absolutePath).getAttributeInt(
                ExifInterface.TAG_ORIENTATION,
                ExifInterface.ORIENTATION_NORMAL,
            )
        }.getOrDefault(ExifInterface.ORIENTATION_NORMAL)
        val matrix = Matrix()
        when (orientation) {
            ExifInterface.ORIENTATION_ROTATE_90 -> matrix.postRotate(90f)
            ExifInterface.ORIENTATION_ROTATE_180 -> matrix.postRotate(180f)
            ExifInterface.ORIENTATION_ROTATE_270 -> matrix.postRotate(270f)
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.postScale(-1f, 1f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.postScale(1f, -1f)
            ExifInterface.ORIENTATION_TRANSPOSE -> {
                matrix.postRotate(90f); matrix.postScale(-1f, 1f)
            }
            ExifInterface.ORIENTATION_TRANSVERSE -> {
                matrix.postRotate(270f); matrix.postScale(-1f, 1f)
            }
            else -> return bitmap
        }
        return runCatching {
            Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
        }.getOrDefault(bitmap)
    }

    /** 영상 첫 프레임. 검은 첫 장면을 피하려 조금 지난 지점도 시도한다. */
    private fun decodeVideoFrame(file: File, maxDim: Int): Bitmap? {
        val retriever = MediaMetadataRetriever()
        return try {
            retriever.setDataSource(file.absolutePath)
            val frame = retriever.getFrameAtTime(
                300_000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC,
            ) ?: retriever.getFrameAtTime(
                0L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC,
            ) ?: return null
            val (w, h) = AttachmentPreviewLogic.fitSize(
                frame.width, frame.height, maxDim, maxDim,
            )
            if (w == frame.width && h == frame.height) frame
            else Bitmap.createScaledBitmap(frame, w, h, true)
        } catch (e: Exception) {
            null
        } finally {
            runCatching { retriever.release() }
        }
    }
}
