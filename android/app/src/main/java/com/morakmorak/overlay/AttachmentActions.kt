package com.morakmorak.overlay

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * 첨부 메뉴 동작 실행부: 다운로드(기기 저장)·복사·공유·외부 앱 열기.
 *
 * 사진·영상 크게 보기 하단 메뉴와 PDF·txt 메뉴 다이얼로그가 함께 쓴다.
 * 메뉴 구성 규칙은 [AttachmentActionLogic], 원본 캐시는 [AttachmentCache],
 * 캐시 파일의 content URI는 기존 [ApkProvider] 패턴을 그대로 쓴다.
 */
object AttachmentActions {

    /** 기기 저장 결과. [Saved.uri]는 저장된 항목의 MediaStore URI다. */
    sealed interface SaveResult {
        data class Saved(val uri: Uri?, val alreadyExisted: Boolean) : SaveResult

        /** API 28 이하에서 저장 권한이 없어 호출 쪽이 권한을 받아야 한다. */
        data object NeedsPermission : SaveResult

        data object Failed : SaveResult
    }

    data class CopyResult(
        val copied: Boolean,
        val needsPermission: Boolean = false,
        /** API 26·27에서 복사하려고 갤러리에도 저장했는지. */
        val savedToGallery: Boolean = false,
    )

    /**
     * 캐시 첨부 파일의 content URI. [ApkProvider]의
     * `content://<패키지>.apkprovider/attachments/<캐시 파일 이름>` 패턴이다.
     * 파일 이름만 넘기므로 캐시 폴더 밖 경로는 만들 수 없다.
     */
    fun contentUri(ctx: Context, file: File, displayName: String? = null): Uri =
        Uri.Builder()
            .scheme("content")
            .authority("${ctx.packageName}.apkprovider")
            .appendPath("attachments")
            .appendPath(file.name)
            // 받는 앱이 원래 파일 이름을 알 수 있게 쿼리로 실어 보낸다.
            // 여는 파일은 경로만으로 정해지므로 쿼리가 경로를 바꾸지 못한다.
            .apply {
                if (!displayName.isNullOrBlank()) {
                    appendQueryParameter(
                        "name", AttachmentLogic.sanitizeFileName(displayName),
                    )
                }
            }
            .build()

    /**
     * 시스템 공유 시트(ACTION_SEND). content URI 읽기 권한을 함께 넘겨
     * 받는 앱이 캐시 파일을 열 수 있게 한다. ClipData에도 URI를 실어야
     * 선택창을 거쳐 고른 앱까지 권한이 따라간다.
     * 공유할 앱이 없으면 false.
     */
    fun share(ctx: Context, meta: AttachmentMeta, file: File): Boolean =
        runCatching { shareInternal(ctx, meta, file) }.getOrDefault(false)

    private fun shareInternal(
        ctx: Context,
        meta: AttachmentMeta,
        file: File,
    ): Boolean {
        val uri = contentUri(ctx, file, meta.fileName)
        val send = Intent(Intent.ACTION_SEND).apply {
            type = AttachmentLogic.normalizeMime(meta.mimeType)
                ?: "application/octet-stream"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_TITLE, meta.fileName)
            clipData = ClipData.newUri(ctx.contentResolver, meta.fileName, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        val chooser = Intent.createChooser(send, "공유").apply {
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            if (ctx !is Activity) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching { ctx.startActivity(chooser) }.isSuccess
    }

    /**
     * 외부 앱으로 열기(기존 PDF·txt·재생 불가 영상 방식 유지).
     * 여는 앱이 없으면 공유 시트로 넘긴다. 둘 다 안 되면 false.
     */
    fun openExternally(ctx: Context, meta: AttachmentMeta, file: File): Boolean =
        runCatching { openExternallyInternal(ctx, meta, file) }
            .getOrDefault(false)

    private fun openExternallyInternal(
        ctx: Context,
        meta: AttachmentMeta,
        file: File,
    ): Boolean {
        val uri = contentUri(ctx, file, meta.fileName)
        val mime = AttachmentLogic.normalizeMime(meta.mimeType)
            ?: "application/octet-stream"
        val view = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, mime)
            clipData = ClipData.newUri(ctx.contentResolver, meta.fileName, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            if (ctx !is Activity) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        if (runCatching { ctx.startActivity(view) }.isSuccess) return true
        val send = Intent(Intent.ACTION_SEND).apply {
            type = mime
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_TITLE, meta.fileName)
            clipData = ClipData.newUri(ctx.contentResolver, meta.fileName, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        val chooser = Intent.createChooser(send, "파일 열기").apply {
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            if (ctx !is Activity) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching { ctx.startActivity(chooser) }.isSuccess
    }

    /**
     * 클립보드에 첨부 URI를 복사한다(사진·영상 메뉴의 복사).
     * 붙여넣는 앱의 읽기 권한은 시스템이 넘겨주며, 그 처리가 빠진
     * API 26·27에서는 갤러리에 저장한 MediaStore URI를 복사한다.
     * 백그라운드 스레드에서 호출할 것(저장·해시 비교가 있을 수 있다).
     */
    fun copyToClipboard(ctx: Context, meta: AttachmentMeta, file: File): CopyResult =
        runCatching { copyToClipboardInternal(ctx, meta, file) }
            .getOrDefault(CopyResult(copied = false))

    private fun copyToClipboardInternal(
        ctx: Context,
        meta: AttachmentMeta,
        file: File,
    ): CopyResult {
        if (!AttachmentActionLogic.clipboardNeedsSavedUri(Build.VERSION.SDK_INT)) {
            val clip = ClipData.newUri(
                ctx.contentResolver, meta.fileName,
                contentUri(ctx, file, meta.fileName),
            )
            ctx.getSystemService(ClipboardManager::class.java)
                .setPrimaryClip(clip)
            return CopyResult(copied = true)
        }
        return when (val saved = saveToDevice(ctx, meta, file)) {
            is SaveResult.Saved -> {
                val uri = saved.uri
                    ?: return CopyResult(copied = false)
                val clip = ClipData.newUri(
                    ctx.contentResolver, meta.fileName, uri,
                )
                ctx.getSystemService(ClipboardManager::class.java)
                    .setPrimaryClip(clip)
                CopyResult(copied = true, savedToGallery = true)
            }
            SaveResult.NeedsPermission ->
                CopyResult(copied = false, needsPermission = true)
            SaveResult.Failed -> CopyResult(copied = false)
        }
    }

    /**
     * 첨부를 기기에 저장한다(다운로드). 사진·영상은 갤러리,
     * PDF·txt는 다운로드 폴더의 모락모락 폴더에 들어간다.
     * 같은 이름·같은 내용 파일이 이미 있으면 다시 저장하지 않는다.
     * 백그라운드 스레드에서 호출할 것.
     */
    fun saveToDevice(ctx: Context, meta: AttachmentMeta, file: File): SaveResult {
        if (!file.isFile || file.length() <= 0L) return SaveResult.Failed
        return runCatching {
            if (Build.VERSION.SDK_INT >= 29) {
                saveViaMediaStore(ctx, meta, file)
            } else {
                saveLegacy(ctx, meta, file)
            }
        }.getOrDefault(SaveResult.Failed)
    }

    /** API 29+: 권한 없이 MediaStore에 넣는다(IS_PENDING으로 완성 후 공개). */
    private fun saveViaMediaStore(
        ctx: Context,
        meta: AttachmentMeta,
        file: File,
    ): SaveResult {
        val resolver = ctx.contentResolver
        val kind = AttachmentActionLogic.saveKind(meta.mimeType)
        val collection = when (kind) {
            AttachmentActionLogic.SaveKind.IMAGE ->
                MediaStore.Images.Media.getContentUri(
                    MediaStore.VOLUME_EXTERNAL_PRIMARY,
                )
            AttachmentActionLogic.SaveKind.VIDEO ->
                MediaStore.Video.Media.getContentUri(
                    MediaStore.VOLUME_EXTERNAL_PRIMARY,
                )
            AttachmentActionLogic.SaveKind.DOCUMENT ->
                MediaStore.Downloads.getContentUri(
                    MediaStore.VOLUME_EXTERNAL_PRIMARY,
                )
        }
        val relativePath = AttachmentActionLogic.relativePath(meta.mimeType)
        findIdenticalSaved(ctx, collection, relativePath, file)?.let {
            return SaveResult.Saved(it, alreadyExisted = true)
        }
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, meta.fileName)
            put(
                MediaStore.MediaColumns.MIME_TYPE,
                AttachmentLogic.normalizeMime(meta.mimeType),
            )
            put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath)
            put(MediaStore.MediaColumns.IS_PENDING, 1)
            if (kind != AttachmentActionLogic.SaveKind.DOCUMENT) {
                // 갤러리 정렬 기준을 저장 시각으로 맞춘다.
                put(MediaStore.MediaColumns.DATE_TAKEN, System.currentTimeMillis())
            }
        }
        val uri = resolver.insert(collection, values)
            ?: return SaveResult.Failed
        try {
            val out = resolver.openOutputStream(uri)
                ?: throw IllegalStateException("저장 위치를 열 수 없음")
            out.use { stream ->
                file.inputStream().use { input -> input.copyTo(stream) }
            }
            val done = ContentValues().apply {
                put(MediaStore.MediaColumns.IS_PENDING, 0)
            }
            resolver.update(uri, done, null, null)
        } catch (e: Exception) {
            // 반쪽 파일이 갤러리에 남지 않게 pending 행을 지운다.
            runCatching { resolver.delete(uri, null, null) }
            throw e
        }
        return SaveResult.Saved(uri, alreadyExisted = false)
    }

    /**
     * 이미 저장한 같은 파일 찾기. 모락모락 폴더 안에서 크기·내용 해시가
     * 같은 항목이 있으면 이름이 달라도(동명 충돌로 (1)이 붙은 경우 등)
     * 같은 파일로 보고 다시 저장하지 않는다.
     * 다른 앱이 만든 파일은 이 폴더 밖에 있어 건드리지 않는다.
     */
    private fun findIdenticalSaved(
        ctx: Context,
        collection: Uri,
        relativePath: String,
        file: File,
    ): Uri? {
        val resolver = ctx.contentResolver
        val projection = arrayOf(
            MediaStore.MediaColumns._ID,
            MediaStore.MediaColumns.SIZE,
        )
        // RELATIVE_PATH는 끝에 /가 붙어 저장될 수 있어 둘 다 찾는다.
        val cursor = runCatching {
            resolver.query(
                collection, projection,
                "${MediaStore.MediaColumns.RELATIVE_PATH} = ? OR " +
                    "${MediaStore.MediaColumns.RELATIVE_PATH} = ?",
                arrayOf(relativePath, "$relativePath/"), null,
            )
        }.getOrNull() ?: return null
        cursor.use {
            val idIdx = it.getColumnIndex(MediaStore.MediaColumns._ID)
            val sizeIdx = it.getColumnIndex(MediaStore.MediaColumns.SIZE)
            if (idIdx < 0) return null
            while (it.moveToNext()) {
                if (sizeIdx >= 0 && !it.isNull(sizeIdx) &&
                    it.getLong(sizeIdx) != file.length()
                ) {
                    continue
                }
                val uri = Uri.withAppendedPath(
                    collection, it.getLong(idIdx).toString(),
                )
                if (sameContent(ctx, uri, file)) return uri
            }
        }
        return null
    }

    /** 저장된 항목과 캐시 파일의 내용이 같은지 해시로 비교한다(최대 2MB). */
    private fun sameContent(ctx: Context, uri: Uri, file: File): Boolean =
        runCatching {
            val savedHash = ctx.contentResolver.openInputStream(uri)?.use { input ->
                sha256 { buffer -> input.read(buffer) }
            } ?: return false
            val fileHash = file.inputStream().use { input ->
                sha256 { buffer -> input.read(buffer) }
            }
            savedHash.contentEquals(fileHash)
        }.getOrDefault(false)

    private fun sha256(read: (ByteArray) -> Int): ByteArray {
        val digest = MessageDigest.getInstance("SHA-256")
        val buffer = ByteArray(16 * 1024)
        while (true) {
            val count = read(buffer)
            if (count < 0) break
            digest.update(buffer, 0, count)
        }
        return digest.digest()
    }

    /**
     * API 26~28: WRITE_EXTERNAL_STORAGE 권한으로 공용 폴더에 직접 쓴다.
     * 권한이 없으면 [SaveResult.NeedsPermission]을 돌려 호출 쪽
     * 액티비티가 권한을 받은 뒤 다시 부른다.
     */
    private fun saveLegacy(
        ctx: Context,
        meta: AttachmentMeta,
        file: File,
    ): SaveResult {
        if (ctx.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            return SaveResult.NeedsPermission
        }
        val publicType = when (AttachmentActionLogic.saveKind(meta.mimeType)) {
            AttachmentActionLogic.SaveKind.IMAGE -> Environment.DIRECTORY_PICTURES
            AttachmentActionLogic.SaveKind.VIDEO -> Environment.DIRECTORY_MOVIES
            AttachmentActionLogic.SaveKind.DOCUMENT -> Environment.DIRECTORY_DOWNLOADS
        }
        @Suppress("DEPRECATION")
        val dir = File(
            Environment.getExternalStoragePublicDirectory(publicType), "모락모락",
        ).apply { mkdirs() }
        if (!dir.isDirectory) return SaveResult.Failed

        val identical = dir.listFiles()?.firstOrNull { candidate ->
            candidate.isFile && candidate.length() == file.length() &&
                !candidate.name.endsWith(".part") &&
                sameContent(ctx, Uri.fromFile(candidate), file)
        }
        if (identical != null) {
            return SaveResult.Saved(
                scanForUri(ctx, identical, meta.mimeType),
                alreadyExisted = true,
            )
        }
        val existing = dir.list()?.toSet().orEmpty()
        val target = File(
            dir,
            AttachmentActionLogic.uniqueDisplayName(meta.fileName, existing),
        )
        val tmp = File(dir, target.name + ".part")
        try {
            file.inputStream().use { input ->
                tmp.outputStream().use { output -> input.copyTo(output) }
            }
            if (!tmp.renameTo(target)) {
                tmp.copyTo(target, overwrite = true)
                tmp.delete()
            }
        } catch (e: Exception) {
            runCatching { tmp.delete() }
            throw e
        }
        return SaveResult.Saved(
            scanForUri(ctx, target, meta.mimeType),
            alreadyExisted = false,
        )
    }

    /**
     * 미디어 스캐너에 알려 갤러리에 보이게 하고 그 URI를 받는다.
     * 스캔이 늦으면 URI 없이 저장 완료로 본다(파일 자체는 이미 있다).
     * 백그라운드 스레드 전용(최대 3초 기다린다).
     */
    private fun scanForUri(ctx: Context, file: File, mimeType: String): Uri? {
        val latch = CountDownLatch(1)
        var scanned: Uri? = null
        MediaScannerConnection.scanFile(
            ctx, arrayOf(file.absolutePath),
            arrayOf(AttachmentLogic.normalizeMime(mimeType)),
        ) { _, uri ->
            scanned = uri
            latch.countDown()
        }
        runCatching { latch.await(3, TimeUnit.SECONDS) }
        return scanned
    }
}

/**
 * 첨부 메타를 액티비티 인텐트에 싣고 꺼내는 공용 형식.
 * 크게 보기와 파일 메뉴 다이얼로그가 같은 extra를 쓴다.
 * 파일 경로는 넘기지 않는다(캐시 위치는 받는 쪽이 메타로 계산).
 */
object AttachmentIntentExtras {
    private const val EXTRA_ID = "com.morakmorak.overlay.extra.ATTACHMENT_ID"
    private const val EXTRA_NAME = "com.morakmorak.overlay.extra.ATTACHMENT_NAME"
    private const val EXTRA_MIME = "com.morakmorak.overlay.extra.ATTACHMENT_MIME"
    private const val EXTRA_SIZE = "com.morakmorak.overlay.extra.ATTACHMENT_SIZE"

    fun put(intent: Intent, meta: AttachmentMeta): Intent = intent
        .putExtra(EXTRA_ID, meta.id)
        .putExtra(EXTRA_NAME, meta.fileName)
        .putExtra(EXTRA_MIME, meta.mimeType)
        .putExtra(EXTRA_SIZE, meta.sizeBytes)

    fun parse(intent: Intent): AttachmentMeta? {
        val id = intent.getStringExtra(EXTRA_ID)?.takeIf { it.isNotBlank() }
            ?: return null
        val name = intent.getStringExtra(EXTRA_NAME)?.takeIf { it.isNotBlank() }
            ?: return null
        val mime = AttachmentLogic.normalizeMime(
            intent.getStringExtra(EXTRA_MIME),
        ) ?: return null
        return AttachmentMeta(
            id = id,
            fileName = AttachmentLogic.sanitizeFileName(name),
            mimeType = mime,
            sizeBytes = intent.getLongExtra(EXTRA_SIZE, 0L),
        )
    }
}
