package com.morakmorak.overlay

/**
 * 알림·접근성 규칙 테스트 (JUnit 없이 main으로 실행).
 * 실행: kotlinc app/src/main/java/com/morakmorak/overlay/AccessibilityLogic.kt \
 *         app/src/test/java/com/morakmorak/overlay/AccessibilityLogicTest.kt \
 *         -include-runtime -d /tmp/a11y-test.jar
 *       java -jar /tmp/a11y-test.jar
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
    checkEq(
        "채팅 알림 본문 없음",
        AccessibilityLogic.notificationBody("chat", "민지", null),
        "민지 님이 메시지를 보냈어요.",
    )
    checkEq(
        "말랑공 알림 그룹 표시",
        AccessibilityLogic.notificationBody("ball", "민지", "점심"),
        "민지 님이 (점심) 말랑공을 던졌어요.",
    )
    checkEq(
        "파일 알림",
        AccessibilityLogic.notificationBody("file", "민지", null),
        "민지 님이 파일을 보냈어요.",
    )
    checkEq(
        "모르는 종류는 알리지 않음",
        AccessibilityLogic.notificationBody("unknown", "민지", null),
        null,
    )
    check(
        "캐릭터가 보이면 중복 알림 없음",
        !AccessibilityLogic.shouldNotifyOutside(true, false, true, true),
    )
    check(
        "캐릭터가 안 보이면 알림",
        AccessibilityLogic.shouldNotifyOutside(true, false, false, true),
    )
    check(
        "화면 꺼짐이면 알림",
        AccessibilityLogic.shouldNotifyOutside(true, false, true, false),
    )
    check(
        "조용히 모드면 알리지 않음",
        !AccessibilityLogic.shouldNotifyOutside(true, true, false, false),
    )
    check(
        "꺼져 있으면 알리지 않음",
        !AccessibilityLogic.shouldNotifyOutside(false, false, false, false),
    )
    checkEq("테마 기본은 밝게", AccessibilityLogic.normalizeThemeMode(null), "light")
    checkEq("테마 예전 system도 밝게", AccessibilityLogic.normalizeThemeMode("system"), "light")
    checkEq("테마 깨진 값은 밝게", AccessibilityLogic.normalizeThemeMode("x"), "light")
    checkEq("밝게는 기기 다크여도 밝게", AccessibilityLogic.resolveDark("light", true), false)
    checkEq("어둡게만 다크", AccessibilityLogic.resolveDark("dark", false), true)
    checkEq("기본값은 기기 다크여도 밝게", AccessibilityLogic.resolveDark("system", true), false)
    checkEq("글자 크기 허용값", AccessibilityLogic.normalizeTextScale(1.25f), 1.25f)
    checkEq("글자 크기 깨진 값은 보통", AccessibilityLogic.normalizeTextScale(2f), 1f)
    check("앱 설정으로 움직임 줄이기", AccessibilityLogic.shouldReduceMotion(true, 1f))
    check("기기 애니메이션 끄면 움직임 줄이기", AccessibilityLogic.shouldReduceMotion(false, 0f))
    check("기본은 움직임 유지", !AccessibilityLogic.shouldReduceMotion(false, 1f))
    checkEq("화면 켜짐 폴링 간격", AccessibilityLogic.groupPollDelayMs(true, 15_000L), 15_000L)
    checkEq("화면 꺼짐 폴링은 느리게", AccessibilityLogic.groupPollDelayMs(false, 15_000L), 60_000L)

    println("checks=$checks failures=$failures")
    if (failures > 0) kotlin.system.exitProcess(1)
}
