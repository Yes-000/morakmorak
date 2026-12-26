package com.morakmorak.overlay

/** 인앱 문의하기 문구 테스트 (JUnit 없이 main으로 실행). */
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
        "제목에 버전·플랫폼",
        ContactLogic.subject("0.14.30", "Android 14"),
        "[UnM 문의] v0.14.30 · Android 14",
    )
    checkEq("빈 값이면 제목만", ContactLogic.subject("", ""), "[UnM 문의]")
    val body = ContactLogic.body("0.14.30", "Android 14")
    check("본문에 버전", body.contains("앱 버전: 0.14.30"))
    check("본문에 플랫폼", body.contains("플랫폼: Android 14"))
    check("본문 삭제 가능 안내", body.contains("지워도 돼요"))
    checkEq("플랫폼 표기", ContactLogic.platformLabel("14"), "Android 14")
    checkEq("플랫폼 표기 빈 값", ContactLogic.platformLabel(null), "Android")
    checkEq("문의 주소", ContactLogic.CONTACT_EMAIL, "minminy1346@gmail.com")

    println("checks=$checks failures=$failures")
    if (failures > 0) kotlin.system.exitProcess(1)
}
