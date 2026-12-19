package com.morakmorak.overlay

/**
 * 자체 캐릭터 규칙 테스트 (JUnit 없이 main으로 실행).
 * 실행: kotlinc app/src/main/java/com/morakmorak/overlay/CustomCharacter.kt \
 *         app/src/test/java/com/morakmorak/overlay/CustomCharacterLogicTest.kt \
 *         -include-runtime -d /tmp/custom-character-test.jar
 *       java -jar /tmp/custom-character-test.jar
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

fun main() {
    val logic = CustomCharacterLogic

    // 인덱스 문자표 왕복
    check("alphabet size", logic.ALPHABET.length == 36)
    check("char 0", logic.charForIndex(0) == '0')
    check("char 9", logic.charForIndex(9) == '9')
    check("char 10", logic.charForIndex(10) == 'a')
    check("char 35", logic.charForIndex(35) == 'z')
    check("char 36 null", logic.charForIndex(36) == null)
    check("index z", logic.indexOfChar('z') == 35)
    check("index dot", logic.indexOfChar('.') == -1)
    check("index unknown", logic.indexOfChar('!') == -1)

    // 검증: 정상
    val pixels14 = "0".repeat(14 * 14)
    check("valid 14", logic.isValid("떡", 14, 1, pixels14))
    check(
        "valid 56 max palette",
        logic.isValid("큰 그림", 56, 36, "z".repeat(56 * 56)),
    )
    // 검증: 거부 케이스
    check("empty name", !logic.isValid(" ", 14, 1, pixels14))
    check("long name", !logic.isValid("가".repeat(21), 14, 1, pixels14))
    check("angle name", !logic.isValid("<b>", 14, 1, pixels14))
    check("bad size", !logic.isValid("떡", 15, 1, pixels14))
    check("palette 0", !logic.isValid("떡", 14, 0, pixels14))
    check("palette 37", !logic.isValid("떡", 14, 37, pixels14))
    check("short pixels", !logic.isValid("떡", 14, 1, "0".repeat(10)))
    check(
        "index out of palette",
        !logic.isValid("떡", 14, 1, "1" + ".".repeat(14 * 14 - 1)),
    )
    check(
        "all transparent",
        !logic.isValid("떡", 14, 1, ".".repeat(14 * 14)),
    )
    check(
        "bad char",
        !logic.isValid("떡", 14, 2, "!" + ".".repeat(14 * 14 - 1)),
    )

    // 크기 변경: 14 -> 28은 2x2 복제, 다시 14로 줄이면 원래대로
    val checker = buildString {
        for (y in 0 until 14) for (x in 0 until 14) {
            append(if ((x + y) % 2 == 0) '0' else '.')
        }
    }
    val up = logic.resample(checker, 14, 28)
    check("resample up length", up.length == 28 * 28)
    check(
        "resample up blocks",
        up[0] == '0' && up[1] == '0' && up[28] == '0' && up[29] == '0' &&
            up[2] == '.' && up[3] == '.',
    )
    check("resample roundtrip", logic.resample(up, 28, 14) == checker)
    val big = logic.resample(checker, 14, 56)
    check("resample 56 length", big.length == 56 * 56)
    check("resample 56 back", logic.resample(big, 56, 14) == checker)
    check("resample same", logic.resample(checker, 14, 14) == checker)
    check(
        "resample invalid blank",
        logic.resample("0", 14, 28) == ".".repeat(28 * 28),
    )

    // 팔레트 정리: 안 쓰는 색 제거 + 인덱스 재매핑
    val palette = listOf(0xFF111111.toInt(), 0xFF222222.toInt(), 0xFF333333.toInt())
    val (newPalette, newPixels) = logic.normalizePalette(palette, "2.0.")
    check("normalize palette", newPalette == listOf(palette[0], palette[2]))
    check("normalize pixels", newPixels == "1.0.", newPixels)
    val (emptyPalette, emptyPixels) = logic.normalizePalette(palette, "....")
    check("normalize empty keeps one", emptyPalette.size == 1)
    check("normalize empty pixels", emptyPixels == "....")
    val (samePalette, samePixels) = logic.normalizePalette(palette, "012")
    check("normalize all used", samePalette == palette && samePixels == "012")

    // 색 hex 왕복
    check("format hex", logic.formatColorHex(0xFFFAB9BE.toInt()) == "#FAB9BE")
    check("parse hex", logic.parseColorHex("#fab9be") == 0xFFFAB9BE.toInt())
    check("parse hex no hash", logic.parseColorHex("FAB9BE") == 0xFFFAB9BE.toInt())
    check("parse hex bad", logic.parseColorHex("#XYZ") == null)
    check("parse hex null", logic.parseColorHex(null) == null)

    // 상태 라벨
    check("status pending", logic.statusLabel("pending_review") == "심사 대기 중")
    check("status visible", logic.statusLabel("visible") == "공개 중")
    check("status rejected", logic.statusLabel("rejected") == "공개 거절됨")
    check("status hidden", logic.statusLabel("hidden") == "숨김 처리됨")

    // 아트 유효성
    val art = CustomCharacterArt("떡", 14, listOf(0xFFFFFFFF.toInt()), pixels14)
    check("art valid", art.isValid() && art.coloredCount == 14 * 14)
    check(
        "art invalid empty",
        !art.copy(pixels = ".".repeat(14 * 14)).isValid(),
    )

    println("checks=$checks failures=$failures")
    if (failures > 0) kotlin.system.exitProcess(1)
}
