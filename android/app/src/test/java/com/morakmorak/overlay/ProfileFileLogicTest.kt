package com.morakmorak.overlay

/**
 * 닉네임·첨부·활동·제스처 규칙 테스트 (JUnit 없이 main으로 실행).
 * 실행: kotlinc app/src/main/java/com/morakmorak/overlay/ProfileFileLogic.kt \
 *         app/src/main/java/com/morakmorak/overlay/AutoActivityLogic.kt \
 *         app/src/main/java/com/morakmorak/overlay/OverlayLogic.kt \
 *         app/src/test/java/com/morakmorak/overlay/ProfileFileLogicTest.kt \
 *         -include-runtime -d /tmp/profile-file-test.jar
 *       java -jar /tmp/profile-file-test.jar
 */
private var failures = 0
private var checks = 0

private fun check(name: String, cond: Boolean, detail: String = "") {
    checks++
    if (cond) {
        println("PASS $name")
    } else {
        failures++
        println("FAIL $name $detail")
    }
}

private fun checkEq(name: String, actual: Any?, expected: Any?) =
    check(name, actual == expected, "actual=$actual expected=$expected")

fun main() {
    // --- 닉네임 1~20자·금칙 ---
    checkEq("닉네임 정상", NicknameLogic.validate("  옆자리 친구 ").name, "옆자리 친구")
    checkEq("닉네임 한 글자", NicknameLogic.validate("나").name, "나")
    check("닉네임 20자 허용", NicknameLogic.validate("가".repeat(20)).ok)
    checkEq(
        "닉네임 21자 거부",
        NicknameLogic.validate("가".repeat(21)).error,
        NicknameLogic.Error.TOO_LONG,
    )
    checkEq(
        "닉네임 빈 값 거부",
        NicknameLogic.validate("   ").error,
        NicknameLogic.Error.EMPTY,
    )
    checkEq(
        "닉네임 욕설 거부",
        NicknameLogic.validate("시발친구").error,
        NicknameLogic.Error.FORBIDDEN,
    )
    checkEq(
        "닉네임 욕설 우회 표기 거부",
        NicknameLogic.validate("시.발").error,
        NicknameLogic.Error.FORBIDDEN,
    )
    checkEq(
        "닉네임 운영자 사칭 거부",
        NicknameLogic.validate("관리자").error,
        NicknameLogic.Error.FORBIDDEN,
    )
    checkEq(
        "닉네임 admin 사칭 거부",
        NicknameLogic.validate("Admin").error,
        NicknameLogic.Error.FORBIDDEN,
    )
    checkEq(
        "닉네임 제어 문자 거부",
        NicknameLogic.validate("친구\n이름").error,
        NicknameLogic.Error.INVALID_CHARS,
    )

    // --- 첨부 형식·2MB ---
    check("사진 허용", AttachmentLogic.validate("a.png", "image/png", 100).ok)
    check("jpg 허용", AttachmentLogic.validate("a.jpg", "image/jpeg", 100).ok)
    check("mp4 허용", AttachmentLogic.validate("a.mp4", "video/mp4", 100).ok)
    check("webm 허용", AttachmentLogic.validate("a.webm", "video/webm", 100).ok)
    check(
        "mov 허용",
        AttachmentLogic.validate("a.mov", "video/quicktime", 100).ok,
    )
    check(
        "MIME 없으면 영상도 확장자로 판정",
        AttachmentLogic.validate("a.mp4", null, 100).mimeType == "video/mp4",
    )
    checkEq(
        "영상 확장자 위장 거부",
        AttachmentLogic.validate("a.mp4", "image/png", 100).error,
        AttachmentLogic.Error.UNSUPPORTED_TYPE,
    )
    checkEq(
        "영상도 2MB 초과 거부",
        AttachmentLogic.validate(
            "a.mp4", "video/mp4", AttachmentLogic.MAX_BYTES + 1,
        ).error,
        AttachmentLogic.Error.TOO_LARGE,
    )
    check("영상 판정", AttachmentLogic.isVideo("video/mp4; codecs=avc1"))
    check("사진은 영상 아님", !AttachmentLogic.isVideo("image/png"))
    check("사진·영상은 미리보기 있음",
        AttachmentLogic.hasPreview("image/png") &&
            AttachmentLogic.hasPreview("video/webm"))
    check("PDF·txt는 미리보기 없음",
        !AttachmentLogic.hasPreview("application/pdf") &&
            !AttachmentLogic.hasPreview("text/plain"))
    checkEq("영상 라벨", AttachmentLogic.labelFor("video/mp4"), "영상")
    check(
        "MIME 없으면 확장자로 판정",
        AttachmentLogic.validate("a.pdf", null, 100).mimeType == "application/pdf",
    )
    check(
        "txt charset 허용",
        AttachmentLogic.validate("a.txt", "text/plain; charset=utf-8", 100).ok,
    )
    check(
        "2MB 경계 허용",
        AttachmentLogic.validate("a.png", "image/png", AttachmentLogic.MAX_BYTES).ok,
    )
    checkEq(
        "2MB 초과 거부",
        AttachmentLogic.validate(
            "a.png", "image/png", AttachmentLogic.MAX_BYTES + 1,
        ).error,
        AttachmentLogic.Error.TOO_LARGE,
    )
    checkEq(
        "실행 파일 거부",
        AttachmentLogic.validate("a.exe", "application/octet-stream", 100).error,
        AttachmentLogic.Error.UNSUPPORTED_TYPE,
    )
    checkEq(
        "확장자 위장 거부",
        AttachmentLogic.validate("a.png", "application/pdf", 100).error,
        AttachmentLogic.Error.UNSUPPORTED_TYPE,
    )
    checkEq(
        "빈 파일 거부",
        AttachmentLogic.validate("a.png", "image/png", 0).error,
        AttachmentLogic.Error.EMPTY,
    )
    checkEq(
        "파일 이름 경로 제거",
        AttachmentLogic.sanitizeFileName("../../etc/passwd.txt"),
        "passwd.txt",
    )
    checkEq("크기 표시 KB", AttachmentLogic.formatSize(1536), "2KB")
    checkEq("크기 표시 MB", AttachmentLogic.formatSize(2L * 1024 * 1024), "2.0MB")

    // --- 첨부 선택 모드: 사진/파일 분리 ---
    checkEq(
        "사진 모드 extra 왕복",
        AttachmentPickerLogic.parseMode(
            AttachmentPickerLogic.extraValue(AttachmentPickerLogic.Mode.PHOTO),
        ),
        AttachmentPickerLogic.Mode.PHOTO,
    )
    checkEq(
        "파일 모드 extra 왕복",
        AttachmentPickerLogic.parseMode(
            AttachmentPickerLogic.extraValue(AttachmentPickerLogic.Mode.FILE),
        ),
        AttachmentPickerLogic.Mode.FILE,
    )
    checkEq("모드 없음은 거부", AttachmentPickerLogic.parseMode(null), null)
    checkEq(
        "영상 모드 extra 왕복",
        AttachmentPickerLogic.parseMode(
            AttachmentPickerLogic.extraValue(AttachmentPickerLogic.Mode.VIDEO),
        ),
        AttachmentPickerLogic.Mode.VIDEO,
    )
    checkEq("알 수 없는 모드는 거부", AttachmentPickerLogic.parseMode("audio"), null)
    checkEq(
        "API 33은 Photo Picker",
        AttachmentPickerLogic.photoSource(33),
        AttachmentPickerLogic.PhotoSource.PHOTO_PICKER,
    )
    checkEq(
        "API 32는 갤러리 폴백",
        AttachmentPickerLogic.photoSource(32),
        AttachmentPickerLogic.PhotoSource.GALLERY,
    )
    checkEq(
        "minSdk 26은 갤러리 폴백",
        AttachmentPickerLogic.photoSource(26),
        AttachmentPickerLogic.PhotoSource.GALLERY,
    )
    checkEq(
        "사진 모드 MIME은 사진만",
        AttachmentPickerLogic.mimeTypesFor(AttachmentPickerLogic.Mode.PHOTO),
        setOf("image/png", "image/jpeg", "image/gif", "image/webp"),
    )
    checkEq(
        "영상 모드 MIME은 영상만",
        AttachmentPickerLogic.mimeTypesFor(AttachmentPickerLogic.Mode.VIDEO),
        setOf("video/mp4", "video/webm", "video/quicktime"),
    )
    checkEq(
        "파일 모드 MIME은 PDF·txt만",
        AttachmentPickerLogic.mimeTypesFor(AttachmentPickerLogic.Mode.FILE),
        setOf("application/pdf", "text/plain"),
    )
    check(
        "사진 모드에서 사진 허용",
        AttachmentPickerLogic.accepts(
            AttachmentPickerLogic.Mode.PHOTO, "image/jpeg",
        ),
    )
    check(
        "사진 모드에서 PDF 거부",
        !AttachmentPickerLogic.accepts(
            AttachmentPickerLogic.Mode.PHOTO, "application/pdf",
        ),
    )
    check(
        "파일 모드에서 txt 허용",
        AttachmentPickerLogic.accepts(
            AttachmentPickerLogic.Mode.FILE, "text/plain; charset=utf-8",
        ),
    )
    check(
        "파일 모드에서 사진 거부",
        !AttachmentPickerLogic.accepts(
            AttachmentPickerLogic.Mode.FILE, "image/png",
        ),
    )
    check(
        "모드 판정에 MIME 없음 거부",
        !AttachmentPickerLogic.accepts(AttachmentPickerLogic.Mode.PHOTO, null),
    )
    check(
        "영상 모드에서 mp4 허용",
        AttachmentPickerLogic.accepts(
            AttachmentPickerLogic.Mode.VIDEO, "video/mp4",
        ),
    )
    check(
        "영상 모드에서 사진 거부",
        !AttachmentPickerLogic.accepts(
            AttachmentPickerLogic.Mode.VIDEO, "image/png",
        ),
    )
    check(
        "파일 모드에서 영상 거부",
        !AttachmentPickerLogic.accepts(
            AttachmentPickerLogic.Mode.FILE, "video/mp4",
        ),
    )
    check(
        "사진 모드에서 영상 거부",
        !AttachmentPickerLogic.accepts(
            AttachmentPickerLogic.Mode.PHOTO, "video/mp4",
        ),
    )

    // --- 미리보기 크기 계산 ---
    checkEq(
        "작은 원본은 샘플링 없음",
        AttachmentPreviewLogic.sampleSizeFor(400, 300, 540), 1,
    )
    checkEq(
        "큰 원본은 2의 거듭제곱 샘플링",
        AttachmentPreviewLogic.sampleSizeFor(4000, 3000, 540), 4,
    )
    checkEq(
        "크기 모르면 샘플링 없음",
        AttachmentPreviewLogic.sampleSizeFor(0, 0, 540), 1,
    )
    checkEq(
        "비율 유지 축소",
        AttachmentPreviewLogic.fitSize(1920, 1080, 540, 540), 540 to 303,
    )
    checkEq(
        "원본보다 키우지 않음",
        AttachmentPreviewLogic.fitSize(100, 50, 540, 540), 100 to 50,
    )
    checkEq(
        "썸네일 높이 비율",
        AttachmentPreviewLogic.thumbHeightFor(1600, 900, 540, 270, 660), 303,
    )
    checkEq(
        "긴 사진 썸네일 높이 상한",
        AttachmentPreviewLogic.thumbHeightFor(900, 2400, 540, 270, 660), 660,
    )
    checkEq(
        "납작한 사진 썸네일 높이 하한",
        AttachmentPreviewLogic.thumbHeightFor(2400, 600, 540, 270, 660), 270,
    )

    // --- 활동 표시: 공유 꺼짐이면 문구 비공개 ---
    checkEq(
        "활동 공유 꺼짐은 비공개",
        ActivityLogic.bubbleText(false, "문서 작업 중", "활동중", listOf("회사")),
        "활동 비공개 · 회사 · 활동중",
    )
    checkEq(
        "활동 공유 켜짐은 문구 표시",
        ActivityLogic.bubbleText(true, "문서 작업 중", "활동중"),
        "문서 작업 중 · 활동중",
    )
    checkEq(
        "활동 꺼짐이면 서버로 보낼 문구 없음",
        ActivityLogic.outgoingActivity(false, "카카오톡 하는 중", "문서 작업 중"),
        null,
    )
    checkEq(
        "자동 감지가 수동 문구보다 우선",
        ActivityLogic.outgoingActivity(true, "카카오톡 하는 중", "문서 작업 중"),
        "카카오톡 하는 중",
    )
    checkEq(
        "자동 감지 없으면 수동 문구 사용",
        ActivityLogic.outgoingActivity(true, null, "문서 작업 중"),
        "문서 작업 중",
    )
    checkEq(
        "자동·수동 모두 없으면 문구 없음(가짜 기본값 없음)",
        ActivityLogic.outgoingActivity(true, null, ""),
        null,
    )

    // --- 제스처: 내 더블탭만 커지기, 상대는 공 ---
    checkEq(
        "내 단일 탭은 패널",
        OverlayLogic.tapAction(isMe = true, secondTap = false),
        OverlayLogic.TapAction.OPEN_PANEL,
    )
    checkEq(
        "내 더블탭은 내가 커지기",
        OverlayLogic.tapAction(isMe = true, secondTap = true),
        OverlayLogic.TapAction.GROW_SELF,
    )
    checkEq(
        "상대 단일 탭은 공",
        OverlayLogic.tapAction(isMe = false, secondTap = false),
        OverlayLogic.TapAction.THROW_BALL,
    )
    checkEq(
        "상대 더블탭도 커지기 아님(공 한 번)",
        OverlayLogic.tapAction(isMe = false, secondTap = true),
        OverlayLogic.TapAction.THROW_BALL,
    )

    // --- 첨부 탭 메뉴(카카오톡식 다운로드·복사·공유) ---
    checkEq(
        "사진 크게 보기 메뉴",
        AttachmentActionLogic.viewerActions("image/jpeg"),
        listOf(
            AttachmentActionLogic.Action.DOWNLOAD,
            AttachmentActionLogic.Action.COPY,
            AttachmentActionLogic.Action.SHARE,
        ),
    )
    checkEq(
        "영상 크게 보기 메뉴도 같음",
        AttachmentActionLogic.viewerActions("video/mp4"),
        AttachmentActionLogic.viewerActions("image/png"),
    )
    checkEq(
        "PDF는 뷰어 메뉴 없음",
        AttachmentActionLogic.viewerActions("application/pdf"),
        emptyList<AttachmentActionLogic.Action>(),
    )
    checkEq(
        "PDF 탭 메뉴",
        AttachmentActionLogic.fileMenuActions("application/pdf"),
        listOf(
            AttachmentActionLogic.Action.OPEN,
            AttachmentActionLogic.Action.DOWNLOAD,
            AttachmentActionLogic.Action.SHARE,
        ),
    )
    checkEq(
        "txt 탭 메뉴도 같음",
        AttachmentActionLogic.fileMenuActions("text/plain; charset=utf-8"),
        AttachmentActionLogic.fileMenuActions("application/pdf"),
    )
    checkEq(
        "사진은 파일 메뉴 없음",
        AttachmentActionLogic.fileMenuActions("image/png"),
        emptyList<AttachmentActionLogic.Action>(),
    )
    checkEq(
        "메뉴 이름",
        AttachmentActionLogic.Action.values()
            .map { AttachmentActionLogic.labelFor(it) },
        listOf("열기", "다운로드", "복사", "공유"),
    )
    checkEq(
        "사진 저장 위치",
        AttachmentActionLogic.relativePath("image/webp"),
        "Pictures/모락모락",
    )
    checkEq(
        "영상 저장 위치",
        AttachmentActionLogic.relativePath("video/quicktime"),
        "Movies/모락모락",
    )
    checkEq(
        "PDF 저장 위치",
        AttachmentActionLogic.relativePath("application/pdf"),
        "Download/모락모락",
    )
    checkEq(
        "사진 저장 안내 위치",
        AttachmentActionLogic.savedLocationLabel("image/gif"),
        "갤러리",
    )
    checkEq(
        "txt 저장 안내 위치",
        AttachmentActionLogic.savedLocationLabel("text/plain"),
        "다운로드 폴더",
    )
    check(
        "API 28 이하는 저장 권한 필요",
        AttachmentActionLogic.needsLegacyStoragePermission(28),
    )
    check(
        "API 29부터 저장 권한 불필요",
        !AttachmentActionLogic.needsLegacyStoragePermission(29),
    )
    check(
        "API 26·27 복사는 저장 URI 사용",
        AttachmentActionLogic.clipboardNeedsSavedUri(26) &&
            AttachmentActionLogic.clipboardNeedsSavedUri(27),
    )
    check(
        "API 28부터 복사는 캐시 URI 사용",
        !AttachmentActionLogic.clipboardNeedsSavedUri(28),
    )
    checkEq(
        "겹치지 않는 이름 그대로",
        AttachmentActionLogic.uniqueDisplayName("사진.jpg", setOf("다른.jpg")),
        "사진.jpg",
    )
    checkEq(
        "겹치면 (1) 붙임",
        AttachmentActionLogic.uniqueDisplayName("사진.jpg", setOf("사진.jpg")),
        "사진 (1).jpg",
    )
    checkEq(
        "겹침은 대소문자 무시하고 다음 번호",
        AttachmentActionLogic.uniqueDisplayName(
            "사진.JPG", setOf("사진.jpg", "사진 (1).jpg"),
        ),
        "사진 (2).JPG",
    )
    checkEq(
        "확장자 없는 이름 겹침",
        AttachmentActionLogic.uniqueDisplayName("메모", setOf("메모")),
        "메모 (1)",
    )

    println("----")
    println("$checks checks, $failures failures")
    if (failures > 0) kotlin.system.exitProcess(1)
}
