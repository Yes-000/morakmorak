package com.morakmorak.overlay

/**
 * 적응형 폴링·PKCE·채팅 재전송 큐·이미지 메타데이터 제거·
 * tick 정지·권한 고지 순수 규칙 테스트 (JUnit 없이 main으로 실행).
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

private fun bytes(vararg values: Int): ByteArray =
    ByteArray(values.size) { values[it].toByte() }

private fun ascii(text: String): ByteArray =
    text.toByteArray(Charsets.US_ASCII)

/** 방향 값이 든 최소 TIFF(II, IFD0 항목 1개). */
private fun tiff(orientation: Int): ByteArray = bytes(
    0x49, 0x49, 42, 0, 8, 0, 0, 0, // II, 42, IFD0 offset=8
    1, 0, // 항목 수
    0x12, 0x01, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, // 0x0112 SHORT
    0, 0, 0, 0, // 다음 IFD 없음
)

private fun jpegWithExif(orientation: Int): ByteArray {
    val exif = ascii("Exif") + bytes(0, 0) + tiff(orientation) +
        ascii("GPS-SECRET")
    val app1Len = exif.size + 2
    return bytes(0xFF, 0xD8) + // SOI
        bytes(0xFF, 0xE0, 0, 4, 0x4A, 0x46) + // APP0 (유지)
        bytes(0xFF, 0xE1, app1Len shr 8, app1Len and 0xFF) + exif +
        bytes(0xFF, 0xFE, 0, 5) + ascii("hey") + // COM (제거)
        bytes(0xFF, 0xDA, 0, 4, 1, 2, 0x11, 0xFF, 0x00, 0x22, 0xFF, 0xD9)
}

private fun pngChunk(type: String, data: ByteArray): ByteArray {
    val len = data.size
    return bytes(
        len shr 24, len shr 16, len shr 8, len,
    ) + ascii(type) + data + bytes(0, 0, 0, 0) // CRC 자리(검증 안 함)
}

private fun pngWithMeta(orientation: Int): ByteArray =
    bytes(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A) +
        pngChunk("IHDR", ByteArray(13)) +
        pngChunk("tEXt", ascii("Comment\u0000SECRET")) +
        pngChunk("eXIf", tiff(orientation)) +
        pngChunk("IDAT", bytes(1, 2, 3)) +
        pngChunk("IEND", ByteArray(0))

private fun webpChunk(type: String, data: ByteArray): ByteArray {
    val len = data.size
    val pad = if (len % 2 == 1) bytes(0) else ByteArray(0)
    return ascii(type) +
        bytes(len, len shr 8, len shr 16, len shr 24) + data + pad
}

private fun webpWithMeta(): ByteArray {
    val body = webpChunk(
        "VP8X",
        bytes(0x0C, 0, 0, 0, 0, 0, 0, 0, 0, 0), // EXIF|XMP 플래그
    ) + webpChunk("VP8 ", bytes(9, 9, 9, 9)) +
        webpChunk("EXIF", tiff(8) + ascii("SECRET")) +
        webpChunk("XMP ", ascii("<x>SECRET</x>"))
    val riffSize = 4 + body.size
    return ascii("RIFF") +
        bytes(riffSize, riffSize shr 8, riffSize shr 16, riffSize shr 24) +
        ascii("WEBP") + body
}

private fun contains(haystack: ByteArray, needle: String): Boolean {
    val n = ascii(needle)
    if (n.isEmpty() || haystack.size < n.size) return false
    return (0..haystack.size - n.size).any { i ->
        n.indices.all { haystack[i + it] == n[it] }
    }
}

fun main() {
    // ---------- 적응형 폴링 ----------
    checkEq("폴링 활성 15초", PollingLogic.intervalForIdle(0), 15_000L)
    checkEq("폴링 1분 뒤 30초", PollingLogic.intervalForIdle(60_000), 30_000L)
    checkEq("폴링 3분 뒤 60초", PollingLogic.intervalForIdle(180_000), 60_000L)
    checkEq(
        "폴링 활성 지연(지터 없음)",
        PollingLogic.nextDelayMs(0, true, false, true, 0, 0.5),
        15_000L,
    )
    checkEq(
        "폴링 오류 1회 백오프 30초",
        PollingLogic.nextDelayMs(0, true, false, true, 1, 0.5),
        30_000L,
    )
    checkEq(
        "폴링 오류 백오프 상한 120초",
        PollingLogic.nextDelayMs(0, true, false, true, 9, 0.5),
        120_000L,
    )
    checkEq(
        "화면 꺼짐+알림 켜짐 60초",
        PollingLogic.nextDelayMs(0, false, false, true, 0, 0.5),
        60_000L,
    )
    checkEq(
        "화면 꺼짐+알림 꺼짐 중단",
        PollingLogic.nextDelayMs(0, false, false, false, 0, 0.5),
        null,
    )
    checkEq(
        "앱별 숨김+알림 꺼짐 중단",
        PollingLogic.nextDelayMs(0, true, true, false, 0, 0.5),
        null,
    )
    check(
        "폴링 지터 범위",
        PollingLogic.nextDelayMs(0, true, false, true, 0, 0.0) == 13_500L &&
            PollingLogic.nextDelayMs(0, true, false, true, 0, 1.0) == 16_500L,
    )

    // ---------- tick 정지 ----------
    checkEq(
        "움직이면 20fps",
        OverlayLogic.tickDelayMs(true, false, anyMotion = true),
        50L,
    )
    checkEq(
        "정지하면 tick 감속",
        OverlayLogic.tickDelayMs(true, false, anyMotion = false),
        OverlayLogic.STILL_TICK_MS,
    )
    checkEq(
        "움직임 줄이기+정지 더 감속",
        OverlayLogic.tickDelayMs(
            true, false, anyMotion = false, reduceMotion = true,
        ),
        OverlayLogic.REDUCED_STILL_TICK_MS,
    )
    checkEq(
        "화면 꺼짐 tick 중단",
        OverlayLogic.tickDelayMs(false, false, anyMotion = true),
        null,
    )
    check(
        "정지 캐릭터 invalidate 안 함",
        !OverlayLogic.needsInvalidate(false, false, false, false, false, false),
    )
    check(
        "자세 바뀌면 invalidate",
        OverlayLogic.needsInvalidate(true, false, false, false, false, false),
    )
    check(
        "몸짓 중 invalidate",
        OverlayLogic.needsInvalidate(false, false, false, true, false, false),
    )

    // ---------- PKCE ----------
    // RFC 7636 부록 B 테스트 벡터
    checkEq(
        "PKCE challenge 벡터",
        PkceLogic.challengeFor(
            "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
        ),
        "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    )
    val verifier = PkceLogic.verifierFromBytes(ByteArray(32) { it.toByte() })
    checkEq("PKCE verifier 43자", verifier.length, 43)
    check("PKCE verifier 형식", PkceLogic.isValidVerifier(verifier))
    check("PKCE 짧은 verifier 거부", !PkceLogic.isValidVerifier("abc"))
    check("PKCE 만료 판정", !PkceLogic.isFresh(1_000L, 1_000L + PkceLogic.VERIFIER_TTL_MS + 1))
    check("PKCE 유효 판정", PkceLogic.isFresh(1_000L, 2_000L))

    // ---------- 채팅 재전송 큐 ----------
    val item = PendingChat("g1", "안녕\n세상", "req-1", createdAtMs = 1_000L)
    val queue = ChatOutboxLogic.enqueue(emptyList(), item, 1_000L)
    checkEq("큐 적재", queue.size, 1)
    checkEq(
        "큐 같은 멱등키 중복 적재 안 함",
        ChatOutboxLogic.enqueue(queue, item, 2_000L).size,
        1,
    )
    val decoded = ChatOutboxLogic.decode(ChatOutboxLogic.encode(queue))
    checkEq("큐 저장 왕복", decoded, queue)
    checkEq("큐 깨진 줄 무시", ChatOutboxLogic.decode("깨진줄\n").size, 0)
    checkEq("재시도 간격 1회", ChatOutboxLogic.retryDelayMs(1), 5_000L)
    checkEq("재시도 간격 2회", ChatOutboxLogic.retryDelayMs(2), 10_000L)
    checkEq(
        "재시도 간격 상한",
        ChatOutboxLogic.retryDelayMs(99),
        ChatOutboxLogic.RETRY_MAX_MS,
    )
    val rescheduled = ChatOutboxLogic.rescheduled(item, 10_000L)
    checkEq("재예약 시도 수", rescheduled.attempts, 1)
    checkEq("재예약 시각", rescheduled.nextRetryAtMs, 15_000L)
    check(
        "재예약 전에는 due 아님",
        ChatOutboxLogic.due(listOf(rescheduled), 14_999L).isEmpty(),
    )
    check(
        "재예약 시각에 due",
        ChatOutboxLogic.due(listOf(rescheduled), 15_000L).size == 1,
    )
    check("네트워크 오류 재시도", ChatOutboxLogic.isRetryable(0))
    check("429 재시도", ChatOutboxLogic.isRetryable(429))
    check("500 재시도", ChatOutboxLogic.isRetryable(500))
    check("401 버림", !ChatOutboxLogic.isRetryable(401))
    check("403 버림", !ChatOutboxLogic.isRetryable(403))
    check(
        "오래된 큐 정리",
        ChatOutboxLogic.prune(
            listOf(item), 1_000L + ChatOutboxLogic.MAX_AGE_MS + 1,
        ).isEmpty(),
    )

    // ---------- 이미지 메타데이터 제거 ----------
    val jpeg = jpegWithExif(6)
    checkEq(
        "JPEG 방향 읽기",
        ImageStripLogic.orientation(jpeg, "image/jpeg"),
        6,
    )
    val strippedJpeg = ImageStripLogic.strip(jpeg, "image/jpeg")
    check("JPEG strip 성공", strippedJpeg != null)
    check(
        "JPEG EXIF 제거",
        strippedJpeg != null && !contains(strippedJpeg, "GPS-SECRET") &&
            !contains(strippedJpeg, "Exif"),
    )
    check(
        "JPEG 주석 제거·스캔 데이터 유지",
        strippedJpeg != null && !contains(strippedJpeg, "hey") &&
            contains(strippedJpeg, "JF"),
    )
    check(
        "JPEG strip 뒤 방향 없음",
        strippedJpeg != null &&
            ImageStripLogic.orientation(strippedJpeg, "image/jpeg") == 1,
    )

    val png = pngWithMeta(3)
    checkEq("PNG 방향 읽기", ImageStripLogic.orientation(png, "image/png"), 3)
    val strippedPng = ImageStripLogic.strip(png, "image/png")
    check(
        "PNG 텍스트·EXIF 제거",
        strippedPng != null && !contains(strippedPng, "SECRET") &&
            !contains(strippedPng, "eXIf") && contains(strippedPng, "IDAT") &&
            contains(strippedPng, "IEND"),
    )

    val webp = webpWithMeta()
    checkEq(
        "WebP 방향 읽기",
        ImageStripLogic.orientation(webp, "image/webp"),
        8,
    )
    val strippedWebp = ImageStripLogic.strip(webp, "image/webp")
    check(
        "WebP EXIF·XMP 제거",
        strippedWebp != null && !contains(strippedWebp, "SECRET") &&
            contains(strippedWebp, "VP8 "),
    )
    check(
        "WebP VP8X 플래그 정리",
        strippedWebp != null && strippedWebp.size > 20 &&
            (strippedWebp[20].toInt() and 0x0C) == 0,
    )
    check(
        "WebP RIFF 크기 일치",
        strippedWebp != null &&
            (strippedWebp[4].toInt() and 0xFF) +
            ((strippedWebp[5].toInt() and 0xFF) shl 8) +
            ((strippedWebp[6].toInt() and 0xFF) shl 16) +
            ((strippedWebp[7].toInt() and 0xFF) shl 24) ==
            strippedWebp.size - 8,
    )
    checkEq(
        "깨진 JPEG strip 거부",
        ImageStripLogic.strip(bytes(1, 2, 3), "image/jpeg"),
        null,
    )
    checkEq(
        "대상 아닌 형식 strip 안 함",
        ImageStripLogic.strip(jpeg, "image/gif"),
        null,
    )

    // ---------- 권한 고지 ----------
    val usage = PermissionDisclosure.body(
        PermissionDisclosure.Kind.USAGE_ACCESS,
    )
    check(
        "사용정보 고지에 공유 조건 포함",
        usage.contains("활동 공유를 켠 경우에만") &&
            usage.contains("서버로 보내지 않아요"),
    )
    val notif = PermissionDisclosure.body(
        PermissionDisclosure.Kind.NOTIFICATION_ACCESS,
    )
    check(
        "알림 고지에 내용 안 읽음 포함",
        notif.contains("알림 내용은 읽지 않아요") &&
            notif.contains("곡·영상 제목"),
    )
    check(
        "고지 동의 버튼이 여는 설정을 말함",
        PermissionDisclosure.confirmLabel(
            PermissionDisclosure.Kind.USAGE_ACCESS,
        ).contains("사용정보 접근 설정 열기"),
    )

    println("checks=$checks failures=$failures")
    if (failures > 0) kotlin.system.exitProcess(1)
}
