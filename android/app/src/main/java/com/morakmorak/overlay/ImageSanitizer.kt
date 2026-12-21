package com.morakmorak.overlay

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import java.io.ByteArrayOutputStream

/**
 * 업로드 전 이미지 정리 실행부. [ImageStripLogic]의 바이트 제거가
 * 기본이고, 방향이 틀어진 사진만 방향을 픽셀에 적용해 다시
 * 인코딩한다(재인코딩 결과에는 메타데이터가 붙지 않는다).
 *
 * 정리할 수 없으면 null을 돌려준다. 호출 쪽은 원본을 그대로
 * 보내지 말고 업로드를 막아야 한다.
 */
object ImageSanitizer {

    /** 정리 결과. 형식이 바뀌면 [mimeType]도 함께 바뀐다. */
    data class Result(val bytes: ByteArray, val mimeType: String)

    private val strippable = setOf("image/jpeg", "image/png", "image/webp")

    /** 이 형식을 업로드 전에 정리해야 하는지. */
    fun needsSanitize(mimeType: String?): Boolean =
        AttachmentLogic.normalizeMime(mimeType) in strippable

    /**
     * JPEG/PNG/WebP 메타데이터를 제거한다. 대상 형식이 아니면
     * 원본 그대로 돌려준다(GIF·영상·문서는 이 경로를 타지 않는다).
     * 백그라운드 스레드에서 호출할 것.
     */
    fun sanitize(bytes: ByteArray, mimeType: String): Result? {
        val mime = AttachmentLogic.normalizeMime(mimeType) ?: return null
        if (mime !in strippable) return Result(bytes, mime)
        val orientation = ImageStripLogic.orientation(bytes, mime)
        if (orientation == 1) {
            val stripped = ImageStripLogic.strip(bytes, mime)
            if (stripped != null) return Result(stripped, mime)
            // 바이트 제거에 실패하면 재인코딩으로 떨어진다.
        }
        return reencode(bytes, mime, orientation)
    }

    /**
     * 방향을 적용해 다시 인코딩한다. PNG/WebP 재인코딩이 상한을
     * 넘으면 JPEG로 바꿔 담는다(호출 쪽이 파일 이름 확장자를
     * [Result.mimeType]에 맞춰야 한다).
     */
    private fun reencode(
        bytes: ByteArray,
        mime: String,
        orientation: Int,
    ): Result? {
        val decoded = runCatching {
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        }.getOrNull() ?: return null
        val bitmap = applyOrientation(decoded, orientation)
        try {
            val format = when (mime) {
                "image/png" -> Bitmap.CompressFormat.PNG
                @Suppress("DEPRECATION")
                "image/webp" -> Bitmap.CompressFormat.WEBP
                else -> Bitmap.CompressFormat.JPEG
            }
            encode(bitmap, format, quality = 92)?.let { encoded ->
                if (encoded.size <= AttachmentLogic.MAX_BYTES) {
                    return Result(encoded, mime)
                }
            }
            // 상한을 넘으면 JPEG 품질·크기를 줄여 담는다.
            var scaled = bitmap
            repeat(4) {
                encode(scaled, Bitmap.CompressFormat.JPEG, quality = 85)
                    ?.let { encoded ->
                        if (encoded.size <= AttachmentLogic.MAX_BYTES) {
                            return Result(encoded, "image/jpeg")
                        }
                    }
                val nextW = (scaled.width * 3 / 4).coerceAtLeast(1)
                val nextH = (scaled.height * 3 / 4).coerceAtLeast(1)
                if (nextW == scaled.width && nextH == scaled.height) {
                    return null
                }
                val smaller = Bitmap.createScaledBitmap(
                    scaled, nextW, nextH, true,
                )
                if (scaled !== bitmap) scaled.recycle()
                scaled = smaller
            }
            return null
        } finally {
            if (bitmap !== decoded) decoded.recycle()
            bitmap.recycle()
        }
    }

    private fun encode(
        bitmap: Bitmap,
        format: Bitmap.CompressFormat,
        quality: Int,
    ): ByteArray? {
        val out = ByteArrayOutputStream()
        val ok = runCatching { bitmap.compress(format, quality, out) }
            .getOrDefault(false)
        return if (ok && out.size() > 0) out.toByteArray() else null
    }

    /** EXIF 방향(2~8)을 픽셀에 적용한다. 1이면 원본 그대로. */
    private fun applyOrientation(bitmap: Bitmap, orientation: Int): Bitmap {
        val matrix = Matrix()
        when (orientation) {
            2 -> matrix.postScale(-1f, 1f)
            3 -> matrix.postRotate(180f)
            4 -> matrix.postScale(1f, -1f)
            5 -> {
                matrix.postRotate(90f)
                matrix.postScale(-1f, 1f)
            }
            6 -> matrix.postRotate(90f)
            7 -> {
                matrix.postRotate(270f)
                matrix.postScale(-1f, 1f)
            }
            8 -> matrix.postRotate(270f)
            else -> return bitmap
        }
        return runCatching {
            Bitmap.createBitmap(
                bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true,
            )
        }.getOrDefault(bitmap)
    }
}
