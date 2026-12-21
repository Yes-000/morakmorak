package com.morakmorak.overlay

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.widget.Toast
import org.json.JSONObject
import java.io.File
import java.util.UUID

/**
 * 채팅 첨부 선택 전용 투명 액티비티.
 * 오버레이 서비스는 선택 결과를 받을 수 없어 이 액티비티가 선택창을
 * 띄우고, 검증한 파일을 앱 전용 캐시에 잠깐 넣어 토큰만 서비스에
 * 건넨다(인텐트에 2MB 바이트를 싣지 않는다).
 *
 * 모드([EXTRA_MODE])에 따라 여는 선택창이 다르다.
 * - 사진·영상: API 33+ Android Photo Picker(ACTION_PICK_IMAGES),
 *   그 아래·미지원 기기는 갤러리(ACTION_GET_CONTENT).
 *   사진·영상은 문서 선택창으로 보내지 않는다.
 * - 파일: ACTION_OPEN_DOCUMENT, PDF/txt만.
 * 선택을 취소하면 아무 안내 없이 조용히 끝난다.
 */
class FilePickerActivity : Activity() {

    private var mode: AttachmentPickerLogic.Mode? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val pickedMode = AttachmentPickerLogic.parseMode(
            intent.getStringExtra(EXTRA_MODE),
        )
        mode = pickedMode
        if (pickedMode == null) {
            finish()
            return
        }
        // 회전 등으로 재생성된 경우 선택창이 이미 떠 있으므로 다시 열지 않는다.
        if (savedInstanceState == null) launchPicker(pickedMode)
    }

    private fun launchPicker(mode: AttachmentPickerLogic.Mode) {
        val launched = when (mode) {
            AttachmentPickerLogic.Mode.PHOTO,
            AttachmentPickerLogic.Mode.VIDEO -> launchMediaPicker(mode)
            AttachmentPickerLogic.Mode.FILE -> tryStart(
                Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    putExtra(
                        Intent.EXTRA_MIME_TYPES,
                        AttachmentPickerLogic.mimeTypesFor(mode).toTypedArray(),
                    )
                },
            )
        }
        if (!launched) {
            toast(
                when (mode) {
                    AttachmentPickerLogic.Mode.PHOTO ->
                        "사진 선택창을 열지 못했어요"
                    AttachmentPickerLogic.Mode.VIDEO ->
                        "영상 선택창을 열지 못했어요"
                    AttachmentPickerLogic.Mode.FILE ->
                        "파일 선택창을 열지 못했어요"
                },
            )
            finish()
        }
    }

    /**
     * 사진·영상 선택창. API 33+에서는 Photo Picker를 먼저 시도하고,
     * 처리할 앱이 없는 기기(미지원·제조사 변형)에서는 갤러리로 떨어진다.
     * Photo Picker는 타입(image·video)으로 사진/영상을 가른다.
     */
    private fun launchMediaPicker(mode: AttachmentPickerLogic.Mode): Boolean {
        val mimeTypes = AttachmentPickerLogic
            .mimeTypesFor(mode).toTypedArray()
        val mediaType = if (mode == AttachmentPickerLogic.Mode.VIDEO) {
            "video/*"
        } else {
            "image/*"
        }
        if (AttachmentPickerLogic.photoSource(Build.VERSION.SDK_INT) ==
            AttachmentPickerLogic.PhotoSource.PHOTO_PICKER
        ) {
            val photoPicker = Intent(MediaStore.ACTION_PICK_IMAGES).apply {
                type = mediaType
                putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes)
            }
            if (tryStart(photoPicker)) return true
        }
        val gallery = Intent(Intent.ACTION_GET_CONTENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = mediaType
            putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes)
        }
        return tryStart(gallery)
    }

    @Suppress("DEPRECATION")
    private fun tryStart(intent: Intent): Boolean = try {
        startActivityForResult(intent, REQUEST_PICK)
        true
    } catch (e: ActivityNotFoundException) {
        false
    } catch (e: SecurityException) {
        false
    }

    @Deprecated("파일 선택 결과 수신")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        val uri = data?.data
        val pickedMode = mode
        // 선택 취소는 안내 없이 조용히 끝낸다.
        if (requestCode != REQUEST_PICK || resultCode != RESULT_OK ||
            uri == null || pickedMode == null
        ) {
            finish()
            return
        }
        Thread {
            val picked = readPicked(uri, pickedMode)
            runOnUiThread {
                if (picked == null) {
                    finish()
                    return@runOnUiThread
                }
                val token = PendingAttachment.write(
                    this, picked.first, picked.second, picked.third,
                )
                if (token == null) {
                    toast("파일을 준비하지 못했어요. 다시 해주세요")
                    finish()
                    return@runOnUiThread
                }
                runCatching {
                    startService(
                        Intent(this, OverlayService::class.java)
                            .setAction(OverlayService.ACTION_SEND_FILE)
                            .putExtra(OverlayService.EXTRA_ATTACHMENT_TOKEN, token),
                    )
                }.onFailure {
                    PendingAttachment.discard(this, token)
                    toast("파일을 보내지 못했어요. 캐릭터를 다시 띄워 주세요")
                }
                finish()
            }
        }.start()
    }

    /** 선택 파일을 읽고 형식·크기·모드 일치를 검증한다. 실패하면 안내하고 null. */
    private fun readPicked(
        uri: Uri,
        mode: AttachmentPickerLogic.Mode,
    ): Triple<String, String, ByteArray>? {
        var name = "첨부파일"
        var declaredSize = -1L
        runCatching {
            contentResolver.query(uri, null, null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (nameIdx >= 0) {
                        cursor.getString(nameIdx)?.takeIf { it.isNotBlank() }
                            ?.let { name = it }
                    }
                    val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                    if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
                        declaredSize = cursor.getLong(sizeIdx)
                    }
                }
            }
        }
        if (declaredSize > AttachmentLogic.MAX_BYTES) {
            runOnUiThread {
                toast(AttachmentLogic.errorMessage(AttachmentLogic.Error.TOO_LARGE))
            }
            return null
        }
        val bytes = try {
            val input = contentResolver.openInputStream(uri)
                ?: throw IllegalStateException("파일을 열 수 없음")
            input.use { stream ->
                val out = java.io.ByteArrayOutputStream()
                val buffer = ByteArray(16 * 1024)
                while (true) {
                    val read = stream.read(buffer)
                    if (read < 0) break
                    out.write(buffer, 0, read)
                    if (out.size() > AttachmentLogic.MAX_BYTES) break
                }
                out.toByteArray()
            }
        } catch (e: Exception) {
            runOnUiThread { toast("파일을 읽지 못했어요. 다시 선택해 주세요") }
            return null
        }
        val checked = AttachmentLogic.validate(
            name, contentResolver.getType(uri), bytes.size.toLong(),
        )
        if (!checked.ok) {
            runOnUiThread {
                toast(AttachmentLogic.errorMessage(checked.error!!))
            }
            return null
        }
        if (!AttachmentPickerLogic.accepts(mode, checked.mimeType)) {
            runOnUiThread {
                toast(
                    AttachmentLogic.errorMessage(
                        AttachmentLogic.Error.UNSUPPORTED_TYPE,
                    ),
                )
            }
            return null
        }
        // 사진 메타데이터(EXIF 위치·기기 정보 등)는 보내기 전에 지운다.
        // 방향이 틀어진 사진은 방향을 적용해 다시 인코딩되며,
        // 그 과정에서 형식이 바뀌면 파일 이름 확장자도 맞춘다.
        // 정리할 수 없는 사진은 원본을 보내지 않고 막는다.
        if (ImageSanitizer.needsSanitize(checked.mimeType)) {
            val sanitized = ImageSanitizer.sanitize(bytes, checked.mimeType!!)
            if (sanitized == null ||
                sanitized.bytes.size > AttachmentLogic.MAX_BYTES
            ) {
                runOnUiThread { toast("사진을 준비하지 못했어요. 다시 선택해 주세요") }
                return null
            }
            val name = if (sanitized.mimeType == checked.mimeType) {
                checked.fileName!!
            } else {
                val stem = checked.fileName!!.substringBeforeLast('.')
                val ext = when (sanitized.mimeType) {
                    "image/jpeg" -> "jpg"
                    "image/png" -> "png"
                    "image/webp" -> "webp"
                    else -> checked.fileName!!.substringAfterLast('.', "")
                }
                if (ext.isBlank()) stem else "$stem.$ext"
            }
            return Triple(name, sanitized.mimeType, sanitized.bytes)
        }
        return Triple(checked.fileName!!, checked.mimeType!!, bytes)
    }

    private fun toast(msg: String) =
        Toast.makeText(this, msg, Toast.LENGTH_LONG).show()

    companion object {
        /** 첨부 모드 extra. 값은 [AttachmentPickerLogic.extraValue]로 만든다. */
        const val EXTRA_MODE: String =
            "com.morakmorak.overlay.extra.ATTACHMENT_MODE"

        private const val REQUEST_PICK = 4101
    }
}

/**
 * 선택한 첨부를 서비스에 건네는 앱 전용 캐시 보관소.
 * 토큰 파일 쌍(.bin + .json)으로 두고, 서비스가 읽으면 바로 지운다.
 */
object PendingAttachment {
    private fun dir(ctx: Context): File =
        File(ctx.cacheDir, "pending-attachment").apply { mkdirs() }

    fun write(
        ctx: Context,
        fileName: String,
        mimeType: String,
        bytes: ByteArray,
    ): String? = runCatching {
        cleanupOld(ctx)
        val token = UUID.randomUUID().toString()
        File(dir(ctx), "$token.bin").writeBytes(bytes)
        File(dir(ctx), "$token.json").writeText(
            JSONObject()
                .put("fileName", fileName)
                .put("mimeType", mimeType)
                .put("size", bytes.size)
                .toString(),
        )
        token
    }.getOrNull()

    /** 토큰 파일을 읽고 지운다. 검증에 실패하면 null. */
    fun take(ctx: Context, token: String): Triple<String, String, ByteArray>? {
        if (!token.matches(Regex("[A-Za-z0-9-]{8,64}"))) return null
        val bin = File(dir(ctx), "$token.bin")
        val meta = File(dir(ctx), "$token.json")
        return try {
            if (!bin.exists() || !meta.exists()) return null
            if (bin.length() > AttachmentLogic.MAX_BYTES) return null
            val json = JSONObject(meta.readText())
            val bytes = bin.readBytes()
            val checked = AttachmentLogic.validate(
                json.optString("fileName", "첨부파일"),
                json.optString("mimeType", ""),
                bytes.size.toLong(),
            )
            if (!checked.ok) null
            else Triple(checked.fileName!!, checked.mimeType!!, bytes)
        } catch (e: Exception) {
            null
        } finally {
            runCatching { bin.delete() }
            runCatching { meta.delete() }
        }
    }

    fun discard(ctx: Context, token: String) {
        if (!token.matches(Regex("[A-Za-z0-9-]{8,64}"))) return
        runCatching { File(dir(ctx), "$token.bin").delete() }
        runCatching { File(dir(ctx), "$token.json").delete() }
    }

    /** 로그아웃 정리: 아직 보내지 않은 선택 첨부를 전부 지운다. */
    fun clearAll(ctx: Context) {
        runCatching {
            dir(ctx).listFiles()?.forEach { file ->
                runCatching { file.delete() }
            }
        }
    }

    private fun cleanupOld(ctx: Context) {
        val cutoff = System.currentTimeMillis() - 60 * 60 * 1000L
        dir(ctx).listFiles()?.forEach { file ->
            if (file.lastModified() < cutoff) runCatching { file.delete() }
        }
    }
}
