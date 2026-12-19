package com.morakmorak.overlay

/**
 * 닉네임·활동 표시·파일 첨부 중 Android/네트워크에 의존하지 않는 순수 규칙.
 * 웹과 같은 기준(닉네임 1~20자·금칙어, 첨부 사진/영상/PDF/txt·2MB)을
 * 단위 테스트로 고정하기 위해 분리했다.
 */

/** 첨부 파일 메타데이터. 서버 응답과 대화 기록이 함께 쓴다. */
data class AttachmentMeta(
    val id: String,
    val fileName: String,
    val mimeType: String,
    val sizeBytes: Long,
)

object NicknameLogic {
    const val MAX_LENGTH: Int = 20

    enum class Error { EMPTY, TOO_LONG, FORBIDDEN, INVALID_CHARS }

    data class Result(val name: String?, val error: Error?) {
        val ok: Boolean get() = name != null && error == null
    }

    /**
     * 욕설·사칭 금칙어. 공백·기호를 지운 압축형에서 부분 문자열로 찾으므로
     * "시 발", "시.발" 같은 우회 표기도 걸린다. 서버 검증이 최종 판정이다.
     */
    private val forbidden = listOf(
        // 욕설
        "씨발", "시발", "병신", "개새끼", "새끼", "좆", "존나", "지랄",
        "미친놈", "미친년", "등신", "호로새끼", "느금마", "니애미",
        "fuck", "shit", "bitch",
        // 운영자·공식 사칭
        "관리자", "운영자", "운영진", "고객센터", "모락모락공식", "unm공식", "유엔엠공식",
        "admin", "administrator", "moderator", "official", "system",
    )

    /** 앞뒤 공백을 자르고 연속 공백을 한 칸으로 줄인다. */
    fun normalize(raw: String): String =
        raw.trim().replace(Regex("\\s+"), " ")

    fun validate(raw: String): Result {
        // 줄바꿈·탭 같은 제어 문자는 공백으로 접히기 전에 먼저 막는다.
        if (raw.any { it.isISOControl() }) {
            return Result(null, Error.INVALID_CHARS)
        }
        val name = normalize(raw)
        if (name.isEmpty()) return Result(null, Error.EMPTY)
        // 제어 문자·제로폭 문자·줄바꿈은 이름표/채팅을 깨뜨리므로 막는다.
        if (name.any { it.isISOControl() || it in "​‌‍﻿" }) {
            return Result(null, Error.INVALID_CHARS)
        }
        if (name.codePointCount(0, name.length) > MAX_LENGTH) {
            return Result(null, Error.TOO_LONG)
        }
        val compact = name.lowercase().filter { it.isLetterOrDigit() }
        if (forbidden.any { compact.contains(it) }) {
            return Result(null, Error.FORBIDDEN)
        }
        return Result(name, null)
    }

    fun errorMessage(error: Error): String = when (error) {
        Error.EMPTY -> "닉네임을 입력해 주세요."
        Error.TOO_LONG -> "닉네임은 ${MAX_LENGTH}자까지예요."
        Error.FORBIDDEN -> "쓸 수 없는 말이 들어 있어요. 다른 닉네임을 써 주세요."
        Error.INVALID_CHARS -> "닉네임에 쓸 수 없는 문자가 들어 있어요."
    }
}

object AttachmentLogic {
    /** 첨부 상한 2MB(2MiB). */
    const val MAX_BYTES: Long = 2L * 1024L * 1024L

    /** 사진 선택에서 허용하는 형식만. */
    val imageMimeTypes: Set<String> = setOf(
        "image/png", "image/jpeg", "image/gif", "image/webp",
    )

    /**
     * 영상 선택에서 허용하는 형식만. 2MB 상한은 사진과 같다.
     * 앱 내 재생(VideoView)이 되는 컨테이너만 받는다.
     * 서버 허용 목록과 같은 집합이어야 하며, 서버가 더 좁으면
     * 업로드 단계에서 거절 문구가 나간다.
     */
    val videoMimeTypes: Set<String> = setOf(
        "video/mp4", "video/webm", "video/quicktime",
    )

    /** 파일 선택에서 허용하는 형식만(PDF·txt). */
    val documentMimeTypes: Set<String> = setOf(
        "application/pdf", "text/plain",
    )

    /** 허용 형식: 사진(png/jpg/gif/webp)·영상(mp4/webm/mov)·PDF·txt만. */
    val allowedMimeTypes: Set<String> =
        imageMimeTypes + videoMimeTypes + documentMimeTypes

    private val mimeByExtension = mapOf(
        "png" to "image/png",
        "jpg" to "image/jpeg",
        "jpeg" to "image/jpeg",
        "gif" to "image/gif",
        "webp" to "image/webp",
        "mp4" to "video/mp4",
        "m4v" to "video/mp4",
        "webm" to "video/webm",
        "mov" to "video/quicktime",
        "pdf" to "application/pdf",
        "txt" to "text/plain",
    )

    enum class Error { EMPTY, TOO_LARGE, UNSUPPORTED_TYPE }

    data class Result(
        val fileName: String?,
        val mimeType: String?,
        val error: Error?,
    ) {
        val ok: Boolean get() = error == null && fileName != null && mimeType != null
    }

    fun extensionOf(fileName: String): String =
        fileName.substringAfterLast('.', "").lowercase()

    /** "text/plain; charset=utf-8" 같은 값을 기본 MIME으로 정리한다. */
    fun normalizeMime(raw: String?): String? {
        val mime = raw?.substringBefore(';')?.trim()?.lowercase()
            ?.takeIf { it.isNotBlank() } ?: return null
        return when (mime) {
            "image/jpg" -> "image/jpeg"
            "video/x-m4v" -> "video/mp4"
            else -> mime
        }
    }

    /**
     * 파일 이름·MIME·크기를 검증한다.
     * MIME이 비었거나 octet-stream이면 확장자로 판정하고,
     * MIME과 확장자가 서로 다른 허용 형식을 가리키면 위장으로 보고 막는다.
     */
    fun validate(fileName: String, mimeType: String?, sizeBytes: Long): Result {
        val safeName = sanitizeFileName(fileName)
        if (sizeBytes <= 0L) return Result(null, null, Error.EMPTY)
        if (sizeBytes > MAX_BYTES) return Result(null, null, Error.TOO_LARGE)
        val byExtension = mimeByExtension[extensionOf(safeName)]
        val declared = normalizeMime(mimeType)
            ?.takeIf { it != "application/octet-stream" }
        val mime = when {
            declared != null && declared in allowedMimeTypes -> {
                if (byExtension != null && byExtension != declared) {
                    return Result(null, null, Error.UNSUPPORTED_TYPE)
                }
                declared
            }
            declared == null && byExtension != null -> byExtension
            else -> return Result(null, null, Error.UNSUPPORTED_TYPE)
        }
        return Result(safeName, mime, null)
    }

    fun errorMessage(error: Error): String = when (error) {
        Error.EMPTY -> "빈 파일은 보낼 수 없어요."
        Error.TOO_LARGE -> "파일은 2MB까지 보낼 수 있어요."
        Error.UNSUPPORTED_TYPE -> "사진, 영상, PDF, txt 파일만 보낼 수 있어요."
    }

    /**
     * 표시·캐시 저장용 파일 이름 정리. 경로 구분자·제어 문자를 지우고
     * 길이를 제한해 캐시 폴더 밖으로 나가지 않게 한다.
     */
    fun sanitizeFileName(raw: String): String {
        val base = raw.substringAfterLast('/').substringAfterLast('\\')
            .filter { !it.isISOControl() }
            .replace(Regex("[<>:\"|?*]"), "_")
            .trim().trim('.')
        val limited = if (base.length > 120) {
            val ext = extensionOf(base)
            val stem = base.substringBeforeLast('.').take(110)
            if (ext.isNotBlank()) "$stem.$ext" else base.take(120)
        } else base
        return limited.ifBlank { "첨부파일" }
    }

    /** 첨부 id를 캐시 파일 이름 조각으로 쓸 수 있게 정리한다. */
    fun sanitizeId(raw: String): String =
        raw.filter { it.isLetterOrDigit() || it == '-' || it == '_' }
            .take(80).ifBlank { "attachment" }

    fun isImage(mimeType: String): Boolean =
        normalizeMime(mimeType) in imageMimeTypes

    fun isVideo(mimeType: String): Boolean =
        normalizeMime(mimeType) in videoMimeTypes

    /** 인라인 미리보기(썸네일)를 만들 수 있는 첨부인지. */
    fun hasPreview(mimeType: String): Boolean =
        isImage(mimeType) || isVideo(mimeType)

    /** 첨부 종류 이름. 말풍선 문구용이며, 화면 아이콘은 선 아이콘으로 그린다. */
    fun labelFor(mimeType: String): String = when {
        isImage(mimeType) -> "사진"
        isVideo(mimeType) -> "영상"
        normalizeMime(mimeType) == "application/pdf" -> "PDF"
        else -> "파일"
    }

    fun formatSize(sizeBytes: Long): String = when {
        sizeBytes < 1024L -> "${sizeBytes}B"
        sizeBytes < 1024L * 1024L -> "${(sizeBytes + 512L) / 1024L}KB"
        else -> {
            val tenths = (sizeBytes * 10L + 512L * 1024L) / (1024L * 1024L)
            "${tenths / 10}.${tenths % 10}MB"
        }
    }
}

/**
 * 인라인 미리보기 크기 계산. 디코딩 자체는 Android 쪽
 * (AttachmentPreview)이 맡고, 여기서는 비율·샘플링 규칙만 고정한다.
 */
object AttachmentPreviewLogic {
    /** 기록 탭 썸네일 한 변 상한(px). 말풍선은 더 작게 따로 요청한다. */
    const val THUMB_MAX_DIM_PX: Int = 540

    /** 말풍선 썸네일 한 변 상한(px). */
    const val BUBBLE_MAX_DIM_PX: Int = 420

    /** 크게 보기 디코딩 한 변 상한(px). 원본이 커도 메모리 상한을 둔다. */
    const val FULL_MAX_DIM_PX: Int = 2048

    /**
     * BitmapFactory inSampleSize(2의 거듭제곱).
     * 샘플링 후에도 긴 변이 [maxDim] 이상으로 남는 가장 큰 값을 고른다.
     * 원본이 이미 작거나 크기를 모르면 1.
     */
    fun sampleSizeFor(srcW: Int, srcH: Int, maxDim: Int): Int {
        if (srcW <= 0 || srcH <= 0 || maxDim <= 0) return 1
        var sample = 1
        while (maxOf(srcW, srcH) / (sample * 2) >= maxDim) {
            sample *= 2
        }
        return sample
    }

    /**
     * 원본 비율을 유지하며 [maxW]x[maxH] 안에 들어가는 표시 크기.
     * 원본보다 키우지는 않는다. 크기를 모르면 상자 크기를 그대로 쓴다.
     */
    fun fitSize(srcW: Int, srcH: Int, maxW: Int, maxH: Int): Pair<Int, Int> {
        if (maxW <= 0 || maxH <= 0) return 0 to 0
        if (srcW <= 0 || srcH <= 0) return maxW to maxH
        val scale = minOf(
            maxW.toFloat() / srcW,
            maxH.toFloat() / srcH,
            1f,
        )
        return maxOf(1, (srcW * scale).toInt()) to
            maxOf(1, (srcH * scale).toInt())
    }

    /**
     * 기록 탭 썸네일 높이. 너비는 고정하고 비율대로 높이를 정하되,
     * 너무 납작하거나 긴 사진이 기록을 밀어내지 않게 [minH]~[maxH]로 자른다
     * (잘린 만큼은 CENTER_CROP으로 채운다).
     */
    fun thumbHeightFor(
        srcW: Int,
        srcH: Int,
        thumbW: Int,
        minH: Int,
        maxH: Int,
    ): Int {
        if (srcW <= 0 || srcH <= 0 || thumbW <= 0) return maxH
        val h = (thumbW.toLong() * srcH / srcW).toInt()
        return h.coerceIn(minH, maxH)
    }
}

/**
 * 첨부 선택 방식. 오버레이의 + 메뉴에서 사진/영상/파일을 먼저 고르고,
 * 고른 모드를 선택 액티비티에 extra로 건넨다.
 * 사진·영상은 문서 선택창(ACTION_OPEN_DOCUMENT)이 아니라 전용
 * 선택창으로 연다: API 33+는 Android Photo Picker, 그 아래는
 * 갤러리(ACTION_GET_CONTENT)로 떨어진다.
 */
object AttachmentPickerLogic {
    enum class Mode { PHOTO, VIDEO, FILE }

    /** 사진·영상 모드에서 실제로 여는 선택창 종류. */
    enum class PhotoSource { PHOTO_PICKER, GALLERY }

    /** Android Photo Picker(ACTION_PICK_IMAGES)가 들어간 API 레벨. */
    const val PHOTO_PICKER_MIN_SDK: Int = 33

    fun extraValue(mode: Mode): String = when (mode) {
        Mode.PHOTO -> "photo"
        Mode.VIDEO -> "video"
        Mode.FILE -> "file"
    }

    /** 알 수 없는 값은 null — 엉뚱한 선택창을 열지 않고 조용히 끝낸다. */
    fun parseMode(raw: String?): Mode? = when (raw?.trim()?.lowercase()) {
        "photo" -> Mode.PHOTO
        "video" -> Mode.VIDEO
        "file" -> Mode.FILE
        else -> null
    }

    fun photoSource(sdkInt: Int): PhotoSource =
        if (sdkInt >= PHOTO_PICKER_MIN_SDK) PhotoSource.PHOTO_PICKER
        else PhotoSource.GALLERY

    /** 모드별 선택창에 걸 MIME 필터. */
    fun mimeTypesFor(mode: Mode): Set<String> = when (mode) {
        Mode.PHOTO -> AttachmentLogic.imageMimeTypes
        Mode.VIDEO -> AttachmentLogic.videoMimeTypes
        Mode.FILE -> AttachmentLogic.documentMimeTypes
    }

    /**
     * 선택 결과가 고른 모드와 맞는지. 선택창 필터를 우회한 결과가
     * 와도 사진 모드에서 PDF를, 파일 모드에서 사진을 보내지 않는다.
     */
    fun accepts(mode: Mode, mimeType: String?): Boolean {
        val mime = AttachmentLogic.normalizeMime(mimeType) ?: return false
        return mime in mimeTypesFor(mode)
    }
}

/**
 * 첨부 탭 메뉴 규칙(카카오톡식). 사진·영상 크게 보기의 하단 메뉴와
 * PDF·txt 탭 메뉴 다이얼로그가 어떤 동작을 어떤 순서로 보여줄지,
 * 다운로드가 어디에 저장되는지를 Android 없이 고정한다.
 * 실제 저장·복사·공유 실행은 AttachmentActions가 맡는다.
 */
object AttachmentActionLogic {

    enum class Action { OPEN, DOWNLOAD, COPY, SHARE }

    /** 다운로드 저장 위치 종류. MediaStore 컬렉션 선택의 기준이다. */
    enum class SaveKind { IMAGE, VIDEO, DOCUMENT }

    /** 사진·영상 크게 보기 하단 메뉴. 그 외 형식은 뷰어를 쓰지 않는다. */
    fun viewerActions(mimeType: String): List<Action> =
        if (AttachmentLogic.hasPreview(mimeType)) {
            listOf(Action.DOWNLOAD, Action.COPY, Action.SHARE)
        } else {
            emptyList()
        }

    /** PDF·txt 탭 메뉴. 사진·영상은 크게 보기로 가므로 여기 오지 않는다. */
    fun fileMenuActions(mimeType: String): List<Action> =
        if (AttachmentLogic.normalizeMime(mimeType) in
            AttachmentLogic.documentMimeTypes
        ) {
            listOf(Action.OPEN, Action.DOWNLOAD, Action.SHARE)
        } else {
            emptyList()
        }

    fun labelFor(action: Action): String = when (action) {
        Action.OPEN -> "열기"
        Action.DOWNLOAD -> "다운로드"
        Action.COPY -> "복사"
        Action.SHARE -> "공유"
    }

    fun saveKind(mimeType: String): SaveKind = when {
        AttachmentLogic.isImage(mimeType) -> SaveKind.IMAGE
        AttachmentLogic.isVideo(mimeType) -> SaveKind.VIDEO
        else -> SaveKind.DOCUMENT
    }

    /**
     * MediaStore 상대 경로(API 29+). 사진은 갤러리(Pictures),
     * 영상은 Movies, PDF·txt는 Download 아래 모락모락 폴더에 모은다.
     */
    fun relativePath(mimeType: String): String = when (saveKind(mimeType)) {
        SaveKind.IMAGE -> "Pictures/모락모락"
        SaveKind.VIDEO -> "Movies/모락모락"
        SaveKind.DOCUMENT -> "Download/모락모락"
    }

    /** 저장 완료 안내에 쓸 위치 이름. */
    fun savedLocationLabel(mimeType: String): String = when (saveKind(mimeType)) {
        SaveKind.IMAGE -> "갤러리"
        SaveKind.VIDEO -> "갤러리"
        SaveKind.DOCUMENT -> "다운로드 폴더"
    }

    /**
     * API 29 미만은 MediaStore 상대 경로 저장이 안 돼
     * WRITE_EXTERNAL_STORAGE 권한이 있어야 공용 폴더에 쓸 수 있다.
     */
    fun needsLegacyStoragePermission(sdkInt: Int): Boolean = sdkInt < 29

    /**
     * 클립보드 URI 읽기 권한은 시스템이 붙여넣는 앱에 넘겨주지만
     * Android 8.0/8.1(API 26·27)만 그 처리가 빠져 있다.
     * 그 버전에서는 갤러리에 저장한 MediaStore URI를 복사한다.
     */
    fun clipboardNeedsSavedUri(sdkInt: Int): Boolean = sdkInt in 26..27

    /**
     * 같은 이름의 다른 파일이 이미 있을 때 겹치지 않는 이름.
     * "사진.jpg" -> "사진 (1).jpg" -> "사진 (2).jpg" …
     * 대소문자는 구분하지 않는다(파일 시스템·MediaStore 표시 기준).
     */
    fun uniqueDisplayName(fileName: String, existingNames: Set<String>): String {
        val taken = existingNames.map { it.lowercase() }.toSet()
        if (fileName.lowercase() !in taken) return fileName
        // 확장자 대소문자는 원래 이름 그대로 둔다.
        val ext = fileName.substringAfterLast('.', "")
        val stem = if (ext.isNotBlank()) {
            fileName.dropLast(ext.length + 1)
        } else {
            fileName
        }
        var n = 1
        while (true) {
            val candidate = if (ext.isNotBlank()) {
                "$stem ($n).$ext"
            } else {
                "$stem ($n)"
            }
            if (candidate.lowercase() !in taken) return candidate
            n++
        }
    }
}

/**
 * 활동 표시 문구. 활동은 캐릭터를 탭했을 때만 말풍선으로 보여주며,
 * 공유가 꺼져 있으면 실제 활동 문구는 절대 내보내지 않는다.
 */
object ActivityLogic {
    fun bubbleText(
        share: Boolean,
        activity: String?,
        presenceLabel: String,
        groupNames: List<String> = emptyList(),
    ): String {
        val groups = groupNames.filter { it.isNotBlank() }
            .joinToString("/").takeIf { it.isNotBlank() }
        val head = when {
            share && !activity.isNullOrBlank() -> activity.trim()
            share -> "활동 공유 중"
            else -> "활동 비공개"
        }
        return listOfNotNull(head, groups, presenceLabel)
            .joinToString(" · ")
    }

    /**
     * 서버로 보낼 내 활동 문구. 공유가 꺼져 있으면 null(서버에서도 비운다).
     * 자동 감지한 지금 앱("○○ 하는 중")이 기본이고, 직접 적은 문구는
     * 자동 감지가 없을 때만 대신 쓴다.
     */
    fun outgoingActivity(
        share: Boolean,
        autoText: String?,
        manualText: String,
    ): String? = AutoActivityLogic.outgoingActivity(share, autoText, manualText)
}
