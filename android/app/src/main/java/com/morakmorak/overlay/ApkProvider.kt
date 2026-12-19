package com.morakmorak.overlay

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import java.io.File
import java.io.FileNotFoundException

/**
 * 내려받은 업데이트 APK·장면 스냅샷·첨부 파일을 건네는 최소 ContentProvider.
 * (androidx FileProvider 없이 수동 빌드라 직접 구현)
 * cacheDir/update/morakmorak.apk, cacheDir/snapshot/scene.png,
 * cacheDir/attachments/ 아래 파일만 읽기 전용으로 연다.
 * 첨부 경로는 정규화해 캐시 폴더 밖으로 나가지 못하게 막는다.
 *
 * 공유·복사·외부 앱 열기가 이 URI를 쓰므로, 받는 앱이 파일 이름·크기를
 * 알 수 있게 query(OpenableColumns)도 답한다.
 */
class ApkProvider : ContentProvider() {
    override fun onCreate(): Boolean = true

    /** URI가 가리키는 캐시 파일. 허용 경로 밖이면 null. */
    private fun resolveFile(uri: Uri): File? {
        val ctx = context ?: return null
        val path = uri.path ?: ""
        return when {
            path == "/snapshot/scene.png" ->
                File(File(ctx.cacheDir, "snapshot"), "scene.png")
            path.startsWith("/attachments/") -> {
                val dir = File(ctx.cacheDir, "attachments")
                val name = AttachmentLogic.sanitizeFileName(
                    Uri.decode(path.removePrefix("/attachments/")),
                )
                val candidate = File(dir, name)
                if (candidate.canonicalPath.startsWith(
                        dir.canonicalPath + File.separator,
                    )
                ) candidate else null
            }
            else -> File(File(ctx.cacheDir, "update"), "morakmorak.apk")
        }
    }

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        // 읽기 전용이다. 쓰기 모드로 열려는 시도는 거부한다.
        if (mode != "r") throw FileNotFoundException("읽기 전용")
        val file = resolveFile(uri)?.takeIf { it.exists() }
            ?: throw FileNotFoundException("파일 없음")
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    }

    override fun getType(uri: Uri): String {
        val path = uri.path ?: ""
        return when {
            path == "/snapshot/scene.png" -> "image/png"
            path.startsWith("/attachments/") -> when (
                AttachmentLogic.extensionOf(path)
            ) {
                "png" -> "image/png"
                "jpg", "jpeg" -> "image/jpeg"
                "gif" -> "image/gif"
                "webp" -> "image/webp"
                "mp4", "m4v" -> "video/mp4"
                "webm" -> "video/webm"
                "mov" -> "video/quicktime"
                "3gp" -> "video/3gpp"
                "pdf" -> "application/pdf"
                "txt" -> "text/plain"
                else -> "application/octet-stream"
            }
            else -> "application/vnd.android.package-archive"
        }
    }

    /**
     * 공유·붙여넣기 받는 앱이 묻는 파일 이름·크기.
     * 첨부는 URI 쿼리의 원래 이름으로 답한다(캐시 이름의 id를 숨긴다).
     */
    override fun query(
        uri: Uri, projection: Array<out String>?, selection: String?,
        selectionArgs: Array<out String>?, sortOrder: String?,
    ): Cursor? {
        val file = resolveFile(uri)?.takeIf { it.exists() } ?: return null
        val displayName = displayNameFor(uri, file)
        val columns = projection?.takeIf { it.isNotEmpty() } ?: arrayOf(
            OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE,
        )
        val cursor = MatrixCursor(columns)
        val row = columns.map { column ->
            when (column) {
                OpenableColumns.DISPLAY_NAME -> displayName
                OpenableColumns.SIZE -> file.length()
                else -> null
            }
        }.toTypedArray()
        cursor.addRow(row)
        return cursor
    }

    private fun displayNameFor(uri: Uri, file: File): String {
        // 캐시 이름은 "<id>-<원래 이름>"이라 원래 이름은 URI 쿼리로 받는다.
        // 쿼리가 없으면(스냅샷·APK) 파일 이름 그대로 답한다.
        val requested = uri.getQueryParameter("name")
            ?.takeIf { it.isNotBlank() }
            ?: return file.name
        return AttachmentLogic.sanitizeFileName(requested)
    }

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0
    override fun update(
        uri: Uri, values: ContentValues?, selection: String?,
        selectionArgs: Array<out String>?,
    ): Int = 0
}
