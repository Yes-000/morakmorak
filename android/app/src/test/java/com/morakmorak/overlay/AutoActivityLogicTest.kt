package com.morakmorak.overlay

/**
 * 현재 앱 자동 감지 규칙 테스트 (JUnit 없이 main으로 실행).
 * 실행: kotlinc app/src/main/java/com/morakmorak/overlay/AutoActivityLogic.kt \
 *         app/src/test/java/com/morakmorak/overlay/AutoActivityLogicTest.kt \
 *         -include-runtime -d /tmp/auto-activity-test.jar
 *       java -jar /tmp/auto-activity-test.jar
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

private fun resumed(pkg: String, at: Long) = AutoActivityLogic.UsageEventLite(
    pkg, AutoActivityLogic.EVENT_RESUMED, at,
)

fun main() {
    // --- 현재 앱 고르기: 가장 최근 재개된 앱 ---
    checkEq(
        "가장 최근 재개 앱이 현재 앱",
        AutoActivityLogic.latestForeground(
            listOf(
                resumed("com.kakao.talk", 100),
                resumed("com.example.mail", 200),
            ),
        )?.packageName,
        "com.example.mail",
    )
    checkEq(
        "순서가 섞여 있어도 시각 기준",
        AutoActivityLogic.latestForeground(
            listOf(
                resumed("com.example.mail", 200),
                resumed("com.kakao.talk", 100),
            ),
        )?.packageName,
        "com.example.mail",
    )
    checkEq(
        "재개 이벤트 없으면 변화 없음(null)",
        AutoActivityLogic.latestForeground(emptyList()),
        null,
    )
    checkEq(
        "같은 앱 안 화면 전환(일시정지)은 현재 앱 유지",
        AutoActivityLogic.latestForeground(
            listOf(
                resumed("com.kakao.talk", 100),
                AutoActivityLogic.UsageEventLite(
                    "com.kakao.talk", AutoActivityLogic.EVENT_PAUSED, 150,
                ),
            ),
        )?.packageName,
        "com.kakao.talk",
    )
    checkEq(
        "화면 꺼짐 뒤에는 현재 앱 없음",
        AutoActivityLogic.latestForeground(
            listOf(
                resumed("com.kakao.talk", 100),
                AutoActivityLogic.UsageEventLite(
                    "android",
                    AutoActivityLogic.EVENT_SCREEN_NON_INTERACTIVE,
                    200,
                ),
            ),
        ),
        null,
    )
    checkEq(
        "잠금 화면 뒤 다시 열면 그 앱이 현재 앱",
        AutoActivityLogic.latestForeground(
            listOf(
                resumed("com.kakao.talk", 100),
                AutoActivityLogic.UsageEventLite(
                    "android", AutoActivityLogic.EVENT_KEYGUARD_SHOWN, 200,
                ),
                resumed("com.kakao.talk", 300),
            ),
        )?.packageName,
        "com.kakao.talk",
    )
    checkEq(
        "홈으로 나가면 런처가 현재 앱(제외는 호출 쪽)",
        AutoActivityLogic.latestForeground(
            listOf(
                resumed("com.kakao.talk", 100),
                resumed("com.sec.android.app.launcher", 200),
            ),
        )?.packageName,
        "com.sec.android.app.launcher",
    )

    // --- 제외 대상: UnM·런처·시스템 UI만 ---
    val launchers = setOf("com.sec.android.app.launcher")
    check(
        "UnM 자신 제외",
        AutoActivityLogic.isExcluded(
            "com.morakmorak.overlay", "com.morakmorak.overlay", launchers,
        ),
    )
    check(
        "런처 제외",
        AutoActivityLogic.isExcluded(
            "com.sec.android.app.launcher", "com.morakmorak.overlay", launchers,
        ),
    )
    check(
        "시스템 UI 제외",
        AutoActivityLogic.isExcluded(
            "com.android.systemui", "com.morakmorak.overlay", launchers,
        ),
    )
    check(
        "권한 창 제외",
        AutoActivityLogic.isExcluded(
            "com.google.android.permissioncontroller",
            "com.morakmorak.overlay",
            launchers,
        ),
    )
    check(
        "일반 앱은 제외 아님(카카오톡)",
        !AutoActivityLogic.isExcluded(
            "com.kakao.talk", "com.morakmorak.overlay", launchers,
        ),
    )
    check(
        "처음 보는 앱도 제외 아님(모든 앱 표시)",
        !AutoActivityLogic.isExcluded(
            "com.some.newapp", "com.morakmorak.overlay", launchers,
        ),
    )
    check(
        "시스템 앱이어도 설정 앱은 표시",
        !AutoActivityLogic.isExcluded(
            "com.android.settings", "com.morakmorak.overlay", launchers,
        ),
    )

    // --- 라벨 그대로 "○○ 하는 중" ---
    checkEq(
        "카카오톡 라벨 그대로",
        AutoActivityLogic.activityTextForLabel("카카오톡"),
        "카카오톡 하는 중",
    )
    checkEq(
        "영문 라벨 그대로",
        AutoActivityLogic.activityTextForLabel("YouTube"),
        "YouTube 하는 중",
    )
    checkEq(
        "라벨 공백 정리",
        AutoActivityLogic.activityTextForLabel("  네이버\n 지도 "),
        "네이버 지도 하는 중",
    )
    checkEq(
        "빈 라벨은 문구 없음",
        AutoActivityLogic.activityTextForLabel("   "),
        null,
    )
    val longText = AutoActivityLogic.activityTextForLabel("가".repeat(50))
    check(
        "긴 라벨은 서버 상한 40자 안에",
        longText != null && longText.length <= 40 &&
            longText.endsWith(" 하는 중"),
        "actual=$longText",
    )

    // --- 제외 앱 유예 ---
    check(
        "유예 전에는 이전 문구 유지",
        !AutoActivityLogic.excludedGraceExpired(1_000L, 1_000L + 5_000L),
    )
    check(
        "유예가 지나면 문구 비움",
        AutoActivityLogic.excludedGraceExpired(
            1_000L, 1_000L + AutoActivityLogic.EXCLUDED_GRACE_MS,
        ),
    )
    check(
        "제외 상태가 아니면 만료 아님",
        !AutoActivityLogic.excludedGraceExpired(0L, 999_999L),
    )

    // --- 서버로 보낼 문구: 자동 기본, 수동 대체, 끄면 없음 ---
    checkEq(
        "공유 꺼짐이면 자동값 있어도 안 보냄",
        AutoActivityLogic.outgoingActivity(false, "카카오톡 하는 중", "수동"),
        null,
    )
    checkEq(
        "자동 감지가 기본",
        AutoActivityLogic.outgoingActivity(true, "카카오톡 하는 중", "수동"),
        "카카오톡 하는 중",
    )
    checkEq(
        "자동 없으면 수동 문구",
        AutoActivityLogic.outgoingActivity(true, null, "문서 작업 중"),
        "문서 작업 중",
    )
    checkEq(
        "둘 다 없으면 문구 없음",
        AutoActivityLogic.outgoingActivity(true, " ", ""),
        null,
    )

    println("checks=$checks failures=$failures")
    if (failures > 0) kotlin.system.exitProcess(1)
}
