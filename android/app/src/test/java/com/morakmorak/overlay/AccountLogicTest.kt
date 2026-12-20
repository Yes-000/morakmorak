package com.morakmorak.overlay

/** 계정 표시 규칙 테스트 (JUnit 없이 main으로 실행). */
private var failures = 0
private var checks = 0

private fun checkEq(name: String, actual: Any?, expected: Any?) {
    checks++
    if (actual == expected) {
        println("PASS $name")
    } else {
        failures++
        println("FAIL $name actual=$actual expected=$expected")
    }
}

fun main() {
    checkEq("카카오 문구", AccountLogic.loginProviderLabel("kakao"), "카카오로 로그인")
    checkEq("Google 문구", AccountLogic.loginProviderLabel("google"), "Google로 로그인")
    checkEq("이메일 문구", AccountLogic.loginProviderLabel("email"), "이메일로 로그인")
    checkEq("null이면 문구 없음", AccountLogic.loginProviderLabel(null), null)
    checkEq("모르는 값은 지어내지 않음", AccountLogic.loginProviderLabel("naver"), null)
    checkEq("대문자·공백 정규화", AccountLogic.normalizeAuthProvider(" Kakao "), "kakao")
    checkEq(
        "계정 한 줄",
        AccountLogic.accountLine("민지", "google"),
        "민지 님 · Google로 로그인",
    )
    checkEq(
        "방식 모르면 로그인 중으로만",
        AccountLogic.accountLine("민지", null),
        "민지 님 로그인 중",
    )
    checkEq(
        "이메일 계정 삭제는 비밀번호 확인",
        AccountLogic.needsPasswordForDelete("email", "a@b.c"), true,
    )
    checkEq(
        "소셜 계정 삭제는 비밀번호 없음",
        AccountLogic.needsPasswordForDelete("kakao", "a@b.c"), false,
    )
    checkEq(
        "방식 모르고 이메일 있으면 비밀번호 확인",
        AccountLogic.needsPasswordForDelete(null, "a@b.c"), true,
    )
    checkEq(
        "방식 모르고 이메일 없으면 확인 문구",
        AccountLogic.needsPasswordForDelete(null, null), false,
    )
    println("checks=$checks failures=$failures")
    if (failures > 0) kotlin.system.exitProcess(1)
}
