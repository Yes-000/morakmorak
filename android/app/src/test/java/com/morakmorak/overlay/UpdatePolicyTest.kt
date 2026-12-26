package com.morakmorak.overlay

/**
 * 스토어/직접배포 업데이트 분기 판정 테스트 (JUnit 없이 main으로 실행).
 * run-unit-tests.sh가 빌드 전에 전부 실행한다.
 */
private var failures = 0
private var checks = 0

private fun check(name: String, cond: Boolean) {
    checks++
    if (cond) println("PASS $name") else { failures++; println("FAIL $name") }
}

fun main() {
    val directPerms = listOf(
        "android.permission.INTERNET",
        UpdatePolicy.INSTALL_PACKAGES_PERMISSION,
    )
    val storePerms = listOf("android.permission.INTERNET")

    // 직접배포: 권한 선언 있음 + Play 설치 아님 -> 기존 인앱 업데이트 유지
    check("direct build is not store",
        !UpdatePolicy.isStoreBuild(directPerms, null))
    check("direct sideload installer is not store",
        !UpdatePolicy.isStoreBuild(directPerms, "com.android.packageinstaller"))

    // 스토어 AAB: build-aab.sh가 권한을 제거 -> 스토어 빌드
    check("store build without install permission",
        UpdatePolicy.isStoreBuild(storePerms, null))
    check("store build empty permissions",
        UpdatePolicy.isStoreBuild(emptyList(), null))

    // Play 설치본은 권한이 남아 있어도 스토어 빌드
    check("play installer is store even with permission",
        UpdatePolicy.isStoreBuild(directPerms, UpdatePolicy.PLAY_INSTALLER_PACKAGE))

    // 권한 목록을 못 읽으면 직접배포 동작을 깨지 않는다
    check("unknown permissions keeps direct behavior",
        !UpdatePolicy.isStoreBuild(null, null))
    check("unknown permissions but play installer is store",
        UpdatePolicy.isStoreBuild(null, UpdatePolicy.PLAY_INSTALLER_PACKAGE))

    // 기존 apkUrl 허용목록 회귀 확인
    check("allowed apk url",
        UpdatePolicy.isAllowedApkUrl("https://morakmorak.pages.dev/morakmorak.apk"))
    check("disallowed host",
        !UpdatePolicy.isAllowedApkUrl("https://example.com/morakmorak.apk"))

    // 최소 버전 강제 판정
    check("forced below min",
        UpdatePolicy.decideUpdate(57, 58, 58, true) ==
            UpdatePolicy.UpdateDecision.FORCED)
    check("not forced at min",
        UpdatePolicy.decideUpdate(58, 58, 58, true) ==
            UpdatePolicy.UpdateDecision.NONE)
    check("recommended below latest",
        UpdatePolicy.decideUpdate(58, 50, 60, true) ==
            UpdatePolicy.UpdateDecision.RECOMMENDED)
    check("no recommendation when latest unknown",
        UpdatePolicy.decideUpdate(58, 0, 0, false) ==
            UpdatePolicy.UpdateDecision.NONE)
    check("unknown current never forced",
        UpdatePolicy.decideUpdate(0, 999, 999, true) ==
            UpdatePolicy.UpdateDecision.NONE)

    // 설치 경로별 알림 대상: Play는 게시된 store 버전만 본다
    check("direct available version",
        UpdatePolicy.availableVersionCode(62, 59, false) == 62)
    check("store available version ignores review build",
        UpdatePolicy.availableVersionCode(62, 59, true) == 59)
    check("store newer notifies",
        UpdatePolicy.hasNewerVersion(58, 59))
    check("store same version silent",
        !UpdatePolicy.hasNewerVersion(59, 59))
    check("unknown current silent",
        !UpdatePolicy.hasNewerVersion(0, 59))
    check("dialog first time",
        UpdatePolicy.shouldShowUpdateDialog(59, 0, 0L, 1000L))
    check("dialog snoozed same version",
        !UpdatePolicy.shouldShowUpdateDialog(59, 59, 1000L, 2000L))
    check("dialog next day",
        UpdatePolicy.shouldShowUpdateDialog(
            59, 59, 1000L, 1000L + UpdatePolicy.UPDATE_DIALOG_INTERVAL_MS))
    check("dialog new version immediately",
        UpdatePolicy.shouldShowUpdateDialog(60, 59, 1000L, 2000L))

    println("checks=$checks failures=$failures")
    if (failures > 0) kotlin.system.exitProcess(1)
}
