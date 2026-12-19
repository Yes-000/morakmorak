package com.morakmorak.overlay

import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId

/**
 * 도메인 경계값 테스트 (JUnit 없이 main으로 실행).
 * 실행: kotlinc QuitDomain.kt NowPackage.kt PresenceJudge.kt UpdatePolicy.kt \
 *         OverlayLogic.kt QuitDomainTest.kt -include-runtime -d /tmp/quit-test.jar
 *       java -jar /tmp/quit-test.jar
 */
private val zone: ZoneId = ZoneId.of("Asia/Seoul")
private var failures = 0
private var checks = 0

private fun ms(date: LocalDate, hour: Int, minute: Int = 0): Long =
    LocalDateTime.of(date.year, date.monthValue, date.dayOfMonth, hour, minute)
        .atZone(zone).toInstant().toEpochMilli()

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
    // 2026-12-18은 금요일, 2026-12-19 토요일 (실제 달력 기준)
    val fri = LocalDate.of(2026, 12, 18)
    checkEq("날짜 요일 전제(금)", fri.dayOfWeek.name, "FRIDAY")

    // --- 카운터 기본 ---
    var records: QuitRecords = emptyMap()
    val t1 = ms(fri, 9, 0)
    val t2 = ms(fri, 10, 30)
    checkEq("미기록 오늘 개수 null", QuitDomain.todayCount(records, t1, zone), null)
    records = QuitDomain.plus(records, t1, zone)
    records = QuitDomain.plus(records, t2, zone)
    checkEq("+1 두 번 = 2", QuitDomain.todayCount(records, t2, zone), 2)
    checkEq("마지막 +1 시각", QuitDomain.lastPlusToday(records, t2, zone), t2)
    records = QuitDomain.minus(records, t2, zone)
    checkEq("-1 후 1, 최근 시각 삭제", QuitDomain.lastPlusToday(records, t2, zone), t1)
    records = QuitDomain.minus(records, t2, zone)
    checkEq("+1 후 -1로 0 = 기록된 0", QuitDomain.todayCount(records, t2, zone), 0)
    val beforeFloor = records
    records = QuitDomain.minus(records, t2, zone)
    checkEq("0에서 -1 무반응(기록된 0 유지)", records, beforeFloor)
    checkEq(
        "미기록에서 -1 무반응(미기록 유지)",
        QuitDomain.minus(emptyMap(), t1, zone), emptyMap<String, List<Long>>(),
    )

    // --- 자정 경계 ---
    val lateNight = ms(fri, 23, 59)
    var night = QuitDomain.plus(emptyMap(), lateNight, zone)
    val nextDay = ms(fri.plusDays(1), 0, 1)
    checkEq("자정 지나면 오늘은 미기록", QuitDomain.todayCount(night, nextDay, zone), null)
    checkEq("어제 개수 확정", QuitDomain.countOn(night, fri), 1)
    night = QuitDomain.minus(night, nextDay, zone)
    checkEq("자정 후 -1은 어제를 못 고침", QuitDomain.countOn(night, fri), 1)
    night = QuitDomain.plus(night, nextDay, zone)
    checkEq("자정 후 +1은 새 날짜에", QuitDomain.todayCount(night, nextDay, zone), 1)

    // --- 페이스: 3일 미만 미등장 ---
    fun dayRecords(vararg entries: Pair<LocalDate, List<Int>>): QuitRecords =
        entries.associate { (date, hours) ->
            QuitDomain.dayKey(date) to hours.map { ms(date, it) }
        }
    val nowFri15 = ms(fri, 15, 0)
    val twoDays = dayRecords(
        fri.minusDays(1) to listOf(9, 10, 11, 12, 13),
        fri.minusDays(2) to listOf(9, 10, 11, 12, 13),
    )
    checkEq("기록 2일이면 페이스 없음", QuitDomain.pace(twoDays, nowFri15, zone), null)
    checkEq(
        "기록일 수 계산", QuitDomain.recordedDaysInWindow(twoDays, nowFri15, zone), 2,
    )

    // --- 페이스: 중앙값·같은 시각 누적 ---
    // 직전 3일(화·수·목, 모두 평일): 15시까지 누적 3, 5, 4 -> 중앙값 4
    val threeDays = dayRecords(
        fri.minusDays(1) to listOf(9, 11, 14, 18, 20), // 15시까지 3
        fri.minusDays(2) to listOf(8, 9, 10, 12, 14, 19), // 15시까지 5
        fri.minusDays(3) to listOf(9, 10, 13, 14), // 15시까지 4
    )
    checkEq("중앙값 4.0", QuitDomain.pace(threeDays, nowFri15, zone), 4.0)
    // 아침 9시 30분 기준: 누적 1, 2, 1 -> 중앙값 1
    checkEq(
        "같은 시각 누적(아침)", QuitDomain.pace(threeDays, ms(fri, 9, 30), zone), 1.0,
    )
    // 오늘 기록은 기준에 안 들어간다
    val withToday = threeDays + (QuitDomain.dayKey(fri) to listOf(ms(fri, 8), ms(fri, 9)))
    checkEq("오늘 제외", QuitDomain.pace(withToday, nowFri15, zone), 4.0)
    // 14일보다 오래된 기록은 제외
    val oldOnly = dayRecords(
        fri.minusDays(15) to listOf(9, 10, 11),
        fri.minusDays(16) to listOf(9, 10, 11),
        fri.minusDays(17) to listOf(9, 10, 11),
    )
    checkEq("14일 밖 기록 제외", QuitDomain.pace(oldOnly, nowFri15, zone), null)

    // --- 페이스: 미기록 제외, 기록된 0 포함 ---
    // 기록일: 어제 5, 그제 기록된 0, 3일 전 5. 사이 미기록일은 무시.
    // 15시 누적: 5, 0, 5 -> 중앙값 5 (0을 빼면 5,5 중앙값도 5라 구분 안 됨)
    // 구분 케이스: 4, 0, 2 -> 중앙값 2 (0 제외 시 3)
    val withZero = dayRecords(
        fri.minusDays(1) to listOf(9, 10, 11, 12),
        fri.minusDays(2) to emptyList(),
        fri.minusDays(4) to listOf(9, 12),
    )
    checkEq("기록된 0 포함 중앙값 2.0", QuitDomain.pace(withZero, nowFri15, zone), 2.0)

    // --- 페이스: 짝수 중앙값 0.5 단위 ---
    val fourDays = dayRecords(
        fri.minusDays(1) to listOf(9, 10, 11, 12, 13), // 5
        fri.minusDays(2) to listOf(9, 10, 11, 12), // 4
        fri.minusDays(3) to listOf(9, 10, 11), // 3
        fri.minusDays(4) to listOf(9, 10), // 2
    )
    checkEq("짝수 중앙값 3.5", QuitDomain.pace(fourDays, nowFri15, zone), 3.5)
    checkEq("반올림 표기 4", QuitDomain.roundedCount(3.5), 4)
    checkEq("거리 0.5 단위", QuitDomain.distanceWidths(3.5, 3), 0.5)

    // --- 평일/주말 분리 ---
    // 토요일(12/19) 기준: 주말 기록일 3일(12/5 토, 12/6 일, 12/12 토)은 15시 누적 8,
    // 평일 기록일들은 2. 주말 3일 이상이라 주말만으로 계산 -> 8
    val sat = fri.plusDays(1)
    val weekendSplit = dayRecords(
        LocalDate.of(2026, 12, 5) to listOf(8, 9, 10, 11, 12, 13, 14, 15),
        LocalDate.of(2026, 12, 6) to listOf(8, 9, 10, 11, 12, 13, 14, 15),
        LocalDate.of(2026, 12, 12) to listOf(8, 9, 10, 11, 12, 13, 14, 15),
        LocalDate.of(2026, 12, 14) to listOf(9, 12),
        LocalDate.of(2026, 12, 15) to listOf(9, 12),
        LocalDate.of(2026, 12, 16) to listOf(9, 12),
        LocalDate.of(2026, 12, 17) to listOf(9, 12),
    )
    // 표본 수 가중 블렌딩: 같은 종류 3표(중앙값 8), 다른 종류 4표x0.5=2표(중앙값 2)
    // -> (8*3 + 2*2) / 5 = 5.6. 하드 스위치처럼 8로 점프하지 않는다.
    checkEq(
        "주말 블렌딩 5.6", QuitDomain.pace(weekendSplit, ms(sat, 15), zone), 5.6,
    )
    // 주말 기록일 2일: (8*2 + 2*2) / 4 = 5.0. 경계에서 갑자기 바뀌지 않는다.
    val weekendFallback = weekendSplit - QuitDomain.dayKey(LocalDate.of(2026, 12, 12))
    checkEq(
        "주말 2일 블렌딩 5.0", QuitDomain.pace(weekendFallback, ms(sat, 15), zone), 5.0,
    )
    // 평일(금) 기준이면 같은 종류가 평일이라 가중이 뒤집힌다:
    // 평일 4표 중앙값 2, 주말 3표x0.5=1.5표 중앙값 8 -> (2*4+8*1.5)/5.5
    val friPace = QuitDomain.pace(weekendSplit, ms(fri, 15), zone)!!
    check(
        "평일 블렌딩은 주말보다 낮음",
        friPace < 5.6 && friPace > 2.0, "pace=$friPace",
    )

    // --- 거리 매핑 ---
    checkEq("차이 2 = 너비 2", QuitDomain.distanceWidths(5.0, 3), 2.0)
    checkEq("상한 4", QuitDomain.distanceWidths(12.0, 3), 4.0)
    checkEq("동률이면 옆(0)", QuitDomain.distanceWidths(3.0, 3), 0.0)
    checkEq("오늘 많으면 옆(0)", QuitDomain.distanceWidths(3.0, 6), 0.0)

    // --- 퇴장: 기준 0이 7일 ---
    // 3주 동안 매일 기록된 0이면 퇴장, 최근에 피운 기록이 있으면 아님
    val zeroLong = (1..21).associate { back ->
        QuitDomain.dayKey(fri.minusDays(back.toLong())) to emptyList<Long>()
    }
    check("기준 0 7일 이어지면 퇴장", QuitDomain.pacemakerRetired(zeroLong, nowFri15, zone))
    val zeroShort = (1..5).associate { back ->
        QuitDomain.dayKey(fri.minusDays(back.toLong())) to emptyList<Long>()
    }
    check("기록 부족하면 퇴장 아님", !QuitDomain.pacemakerRetired(zeroShort, nowFri15, zone))
    val stillSmoking = (1..21).associate { back ->
        val date = fri.minusDays(back.toLong())
        QuitDomain.dayKey(date) to listOf(ms(date, 10), ms(date, 15))
    }
    check("기준 0 아니면 퇴장 아님", !QuitDomain.pacemakerRetired(stillSmoking, nowFri15, zone))

    // --- 평균: 기록된 날만, 오늘 제외 ---
    val avgRecords = dayRecords(
        fri.minusDays(1) to listOf(9, 10, 11, 12, 13, 14), // 6
        fri.minusDays(2) to emptyList(), // 기록된 0 포함
        fri to listOf(9, 10, 11, 12, 13, 14, 15, 16, 17, 18), // 오늘 제외
    )
    checkEq("평균 (6+0)/2=3.0", QuitDomain.averageRecorded(avgRecords, nowFri15, zone), 3.0)
    checkEq("기록 없으면 평균 null", QuitDomain.averageRecorded(emptyMap(), nowFri15, zone), null)

    // --- 간격 문구 ---
    checkEq(
        "1시간 20분", QuitDomain.sinceLastText(ms(fri, 10), ms(fri, 11, 20)),
        "마지막 개비로부터 1시간 20분",
    )
    checkEq("45분", QuitDomain.sinceLastText(ms(fri, 10), ms(fri, 10, 45)), "마지막 개비로부터 45분")
    checkEq("방금", QuitDomain.sinceLastText(ms(fri, 10), ms(fri, 10) + 30_000), "마지막 개비로부터 방금")
    checkEq("2시간", QuitDomain.sinceLastText(ms(fri, 10), ms(fri, 12)), "마지막 개비로부터 2시간")

    // --- 내보내기/가져오기: 공통 스키마 MORAK2. ---
    val export = QuitDomain.exportCode(
        records = withZero,
        mode = QuitMode.REDUCE,
        shareCount = true,
        paceVisible = false,
        profileName = "은상",
        profileVariant = "cloud",
        exportedAtMs = nowFri15,
    )
    check("내보내기 코드 형식 MORAK2.", export.startsWith("MORAK2."), export)
    val imported = QuitDomain.importCode(export)
    check("가져오기 성공", imported != null)
    checkEq("가져오기 기록 복원(기록된 0 포함)", imported?.records, withZero)
    checkEq("가져오기 모드", imported?.mode, QuitMode.REDUCE)
    checkEq("가져오기 공유 토글", imported?.shareCount, true)
    checkEq("가져오기 페이스 표시", imported?.paceVisible, false)
    checkEq("가져오기 프로필 이름", imported?.profileName, "은상")
    checkEq("가져오기 프로필 종류", imported?.profileVariant, "cloud")
    // 공통 스키마 JSON 모양 직접 확인
    val decodedJson = String(
        QuitDomain.base64UrlDecode(export.removePrefix("MORAK2."))!!,
        Charsets.UTF_8,
    )
    check("스키마 quit.records", decodedJson.contains("\"quit\":{\"mode\":\"reduce\""))
    check("스키마 paceVisible", decodedJson.contains("\"paceVisible\":false"))
    check("스키마 profile.name", decodedJson.contains("\"profile\":{\"name\":\"은상\""))

    // 구 Android 코드 하위호환
    val legacy = "MORAK-QUIT-1;2026-12-17:1000,2000;2026-12-16:;2026-12-15:3000"
    val legacyImported = QuitDomain.importCode(legacy)
    checkEq(
        "구 코드 기록", legacyImported?.records,
        mapOf(
            "2026-12-17" to listOf(1000L, 2000L),
            "2026-12-16" to emptyList(),
            "2026-12-15" to listOf(3000L),
        ),
    )
    checkEq("구 코드 모드 없음(기존 유지)", legacyImported?.mode, null)

    // 웹 구 형식 / 데스크톱 구 형식도 읽는다
    fun morak2Of(json: String) =
        "MORAK2." + QuitDomain.base64UrlEncode(json.toByteArray(Charsets.UTF_8))
    val webOld = QuitDomain.importCode(morak2Of(
        "{\"v\":2,\"exportedAt\":\"2026-12-18T00:00:00Z\"," +
            "\"days\":{\"2026-12-17\":{\"times\":[1000,2000],\"updatedAt\":2000}," +
            "\"2026-12-16\":{\"times\":[],\"updatedAt\":0}}," +
            "\"settings\":{\"mode\":\"quit\",\"shareCount\":false,\"pacemaker\":true}," +
            "\"profile\":{\"name\":\"웹이름\"}}",
    ))
    checkEq("웹 구 형식 기록", webOld?.records?.get("2026-12-17"), listOf(1000L, 2000L))
    checkEq("웹 구 형식 기록된 0", webOld?.records?.get("2026-12-16"), emptyList<Long>())
    checkEq("웹 구 형식 모드", webOld?.mode, QuitMode.QUIT)
    val desktopOld = QuitDomain.importCode(morak2Of(
        "{\"v\":2,\"exportedAt\":\"2026-12-18T00:00:00Z\",\"data\":{" +
            "\"days\":{\"2026-12-17\":[5000]},\"mode\":\"reduce\"," +
            "\"shareCount\":true,\"pacemakerOn\":false,\"myName\":\"데스크톱\"}}",
    ))
    checkEq("데스크톱 구 형식 기록", desktopOld?.records?.get("2026-12-17"), listOf(5000L))
    checkEq("데스크톱 구 형식 페이스", desktopOld?.paceVisible, false)

    // 깨진 코드는 전부 null (성공 오표시·조용한 리셋 금지)
    checkEq("빈 코드 실패", QuitDomain.importCode(""), null)
    checkEq("접두사 없는 코드 실패", QuitDomain.importCode("hello"), null)
    checkEq("깨진 base64 실패", QuitDomain.importCode("MORAK2.%%%"), null)
    checkEq("깨진 JSON 실패", QuitDomain.importCode(morak2Of("{\"v\":2,")), null)
    checkEq(
        "v 다르면 실패",
        QuitDomain.importCode(morak2Of("{\"v\":3,\"quit\":{\"records\":{}}}")), null,
    )
    checkEq(
        "records 없으면 실패",
        QuitDomain.importCode(morak2Of("{\"v\":2,\"quit\":{\"mode\":\"reduce\"}}")), null,
    )
    checkEq(
        "날짜 깨지면 실패",
        QuitDomain.importCode(morak2Of(
            "{\"v\":2,\"quit\":{\"records\":{\"2026-13-40\":[1000]}}}",
        )), null,
    )
    checkEq(
        "시각 깨지면 실패",
        QuitDomain.importCode(morak2Of(
            "{\"v\":2,\"quit\":{\"records\":{\"2026-12-17\":[-5]}}}",
        )), null,
    )
    checkEq(
        "모드 깨지면 실패",
        QuitDomain.importCode(morak2Of(
            "{\"v\":2,\"quit\":{\"mode\":\"bogus\",\"records\":{}}}",
        )), null,
    )
    checkEq("구 코드 날짜 깨지면 실패", QuitDomain.importCode("MORAK-QUIT-1;어제:1000"), null)
    check(
        "빈 기록 코드는 유효",
        QuitDomain.importCode(QuitDomain.exportCode(emptyMap()))?.records == emptyMap<String, List<Long>>(),
    )

    // 병합: 날짜별 합집합, 어느 쪽도 잃지 않음
    val merged = QuitDomain.mergeRecords(
        mapOf("2026-12-17" to listOf(1000L, 3000L), "2026-12-16" to emptyList()),
        mapOf("2026-12-17" to listOf(2000L, 3000L), "2026-12-15" to listOf(500L)),
    )
    checkEq("병합 합집합·중복 제거", merged["2026-12-17"], listOf(1000L, 2000L, 3000L))
    checkEq("병합 기록된 0 유지", merged["2026-12-16"], emptyList<Long>())
    checkEq("병합 새 날짜", merged["2026-12-15"], listOf(500L))

    // --- 퇴장 통일식: 같은 시각 기준 0이 7일 (하루 끝 기준 아님) ---
    // 21일 내내 저녁 20시에만 1개비: 15시 기준 중앙값은 0이라 졸기/퇴장,
    // 21시 기준 중앙값은 1이라 퇴장 아님. 구 Android 식(하루 끝)이면
    // 15시에도 퇴장하지 않으므로 이 케이스가 식 차이를 고정한다.
    val eveningOnly = (1..21).associate { back ->
        val date = fri.minusDays(back.toLong())
        QuitDomain.dayKey(date) to listOf(ms(date, 20))
    }
    check(
        "같은 시각(15시) 기준 0이 7일이면 퇴장",
        QuitDomain.pacemakerRetired(eveningOnly, nowFri15, zone),
    )
    check(
        "같은 시각(21시) 기준 1이면 퇴장 아님",
        !QuitDomain.pacemakerRetired(eveningOnly, ms(fri, 21), zone),
    )
    check("기준 0이면 졸기 상태", QuitDomain.pacemakerDozing(eveningOnly, nowFri15, zone))
    check("기준 1이면 졸기 아님", !QuitDomain.pacemakerDozing(eveningOnly, ms(fri, 21), zone))

    // --- 거리 매핑 추가 경계 (Android 기준: 동률=옆) ---
    checkEq("거리 반 너비", QuitDomain.distanceWidths(2.5, 2), 0.5)
    checkEq("거리 정확히 상한", QuitDomain.distanceWidths(7.0, 3), 4.0)
    checkEq("거리 상한 초과 압축", QuitDomain.distanceWidths(7.5, 3), 4.0)
    checkEq("기준 0 동률이면 옆", QuitDomain.distanceWidths(0.0, 0), 0.0)
    checkEq("오늘만 많으면 옆", QuitDomain.distanceWidths(0.5, 3), 0.0)

    // --- 업데이트 검증: 호스트 허용목록 ---
    check("허용 URL", UpdatePolicy.isAllowedApkUrl("https://morakmorak.pages.dev/morakmorak.apk"))
    check("http 거부", !UpdatePolicy.isAllowedApkUrl("http://morakmorak.pages.dev/morakmorak.apk"))
    check("다른 호스트 거부", !UpdatePolicy.isAllowedApkUrl("https://evil.example.com/morakmorak.apk"))
    check(
        "서브도메인 위장 거부",
        !UpdatePolicy.isAllowedApkUrl("https://morakmorak.pages.dev.evil.com/morakmorak.apk"),
    )
    check(
        "userinfo 위장 거부",
        !UpdatePolicy.isAllowedApkUrl("https://morakmorak.pages.dev@evil.com/morakmorak.apk"),
    )
    check(
        "비표준 포트 거부",
        !UpdatePolicy.isAllowedApkUrl("https://morakmorak.pages.dev:8443/morakmorak.apk"),
    )
    check("apk 아닌 경로 거부", !UpdatePolicy.isAllowedApkUrl("https://morakmorak.pages.dev/version.json"))
    check("깨진 URL 거부", !UpdatePolicy.isAllowedApkUrl("::not a url::"))
    checkEq(
        "상대 리다이렉트 허용",
        UpdatePolicy.resolveRedirect("https://morakmorak.pages.dev/a.apk", "/b.apk"),
        "https://morakmorak.pages.dev/b.apk",
    )
    checkEq(
        "외부 리다이렉트 거부",
        UpdatePolicy.resolveRedirect("https://morakmorak.pages.dev/a.apk", "https://evil.com/b.apk"),
        null,
    )
    checkEq(
        "http 리다이렉트 거부",
        UpdatePolicy.resolveRedirect("https://morakmorak.pages.dev/a.apk", "http://morakmorak.pages.dev/b.apk"),
        null,
    )
    check("크기 상한 초과", UpdatePolicy.exceedsSizeLimit(UpdatePolicy.MAX_APK_BYTES + 1))
    check("크기 상한 이내", !UpdatePolicy.exceedsSizeLimit(UpdatePolicy.MAX_APK_BYTES))
    check("스트리밍 크기 초과", UpdatePolicy.downloadedTooMuch(UpdatePolicy.MAX_APK_BYTES + 1))

    // --- awayMinutes=0 전환 끔 ---
    val t0 = ms(fri, 9)
    checkEq(
        "away 0이면 30분 무상호작용도 활동중",
        PresenceJudge.judge(true, t0, 0L, t0 + 30 * 60_000L, 0), PresenceJudge.ONLINE,
    )
    checkEq(
        "away 0이어도 1시간이면 오프라인",
        PresenceJudge.judge(true, t0, 0L, t0 + 60 * 60_000L, 0), PresenceJudge.OFFLINE,
    )
    checkEq(
        "away 0이어도 화면 꺼지면 자리비움",
        PresenceJudge.judge(false, t0, t0, t0 + 60_000L, 0), PresenceJudge.AWAY,
    )
    checkEq(
        "away 5분 경계",
        PresenceJudge.judge(true, t0, 0L, t0 + 5 * 60_000L, 5), PresenceJudge.AWAY,
    )

    // --- 위치 버튼 / 드래그·고정 / tick 순수 로직 ---
    checkEq("위치 슬롯 한 명 가운데", OverlayLogic.edgeSlotFraction(0, 1), 0.5f)
    checkEq("위치 슬롯 첫째", OverlayLogic.edgeSlotFraction(0, 4), 0.08f)
    check("위치 슬롯 마지막", kotlin.math.abs(OverlayLogic.edgeSlotFraction(3, 4) - 0.92f) < 0.001f)
    check(
        "위치 슬롯 단조 증가(교차 없음)",
        (0 until 4).map { OverlayLogic.edgeSlotFraction(it, 4) }
            .zipWithNext().all { (a, b) -> a < b },
    )
    check("드래그 판정 초과", OverlayLogic.isDrag(9f, 0f, 8f))
    check("탭 판정 이하", !OverlayLogic.isDrag(4f, 4f, 8f))
    check("롱프레스 고정 토글 켜기", OverlayLogic.pinAfterLongPress(false))
    check("롱프레스 고정 토글 끄기", !OverlayLogic.pinAfterLongPress(true))
    check("드롭 고정: 롱프레스 후 놓기", OverlayLogic.pinOnDrop(true, true, false))
    check("드롭 고정: 고정된 채 옮기기", OverlayLogic.pinOnDrop(true, false, true))
    check("드롭 고정 아님: 그냥 끌기", !OverlayLogic.pinOnDrop(true, false, false))
    check("드롭 고정 아님: 탭", !OverlayLogic.pinOnDrop(false, true, true))
    checkEq("창 좌표 자르기 아래", OverlayLogic.clampWindowPos(-5f, 1080, 100), 0f)
    checkEq("창 좌표 자르기 위", OverlayLogic.clampWindowPos(2000f, 1080, 100), 980f)
    checkEq("tick 화면 꺼짐 정지", OverlayLogic.tickDelayMs(false, false), null)
    checkEq("tick 화면 꺼짐+숨김도 정지", OverlayLogic.tickDelayMs(false, true), null)
    checkEq("tick 앱별 숨김 감속", OverlayLogic.tickDelayMs(true, true), 1000L)
    checkEq("tick 평소 50ms", OverlayLogic.tickDelayMs(true, false), 50L)

    // --- 친구 상호작용 이벤트/outbox ---
    checkEq("더블탭 판정 창 260ms", OverlayLogic.DOUBLE_TAP_WINDOW_MS, 260L)
    checkEq("상호작용 타입 ball", InteractionType.fromWire("ball"), InteractionType.BALL)
    checkEq("상호작용 타입 grow", InteractionType.fromWire("grow"), InteractionType.GROW)
    checkEq("상호작용 타입 poke 없음", InteractionType.fromWire("poke"), null)
    checkEq("상호작용 타입 greet 없음", InteractionType.fromWire("greet"), null)
    val outboxFull = (1..OverlayLogic.INTERACTION_OUTBOX_MAX).map { i ->
        InteractionEvent(InteractionType.BALL, "서연", i.toLong(), InteractionOrigin.GESTURE)
    }
    val outboxNext = OverlayLogic.appendInteractionOutbox(
        outboxFull,
        InteractionEvent(InteractionType.GROW, "지호", 999L, InteractionOrigin.MENU),
    )
    checkEq("outbox 상한 유지", outboxNext.size, OverlayLogic.INTERACTION_OUTBOX_MAX)
    checkEq("outbox 오래된 것부터 버림", outboxNext.first().at, 2L)
    checkEq("outbox 마지막은 새 이벤트", outboxNext.last().type, InteractionType.GROW)


    // --- 그림자 발자국: 요즘 간격 ---
    // 직전 3일 일별 중앙 간격: 2시간, 1시간, 3시간 -> 중앙값 2시간
    val gapRecords = mapOf(
        QuitDomain.dayKey(fri.minusDays(1)) to
            listOf(ms(fri.minusDays(1), 9), ms(fri.minusDays(1), 11), ms(fri.minusDays(1), 13)),
        QuitDomain.dayKey(fri.minusDays(2)) to
            listOf(ms(fri.minusDays(2), 9), ms(fri.minusDays(2), 10), ms(fri.minusDays(2), 11)),
        QuitDomain.dayKey(fri.minusDays(3)) to
            listOf(ms(fri.minusDays(3), 9), ms(fri.minusDays(3), 12), ms(fri.minusDays(3), 15)),
    )
    checkEq(
        "그림자 간격 중앙값 2시간",
        QuitDomain.shadowGapMs(gapRecords, nowFri15, zone), 2L * 60 * 60 * 1000,
    )
    // 하루 안 간격만: 자정을 넘는 간격은 세지 않는다(어제 마지막~오늘 첫 간격 제외)
    val crossMidnight = gapRecords + (QuitDomain.dayKey(fri) to listOf(ms(fri, 9)))
    checkEq(
        "자정 넘는 간격 제외",
        QuitDomain.shadowGapMs(crossMidnight, nowFri15, zone), 2L * 60 * 60 * 1000,
    )
    // 기록 3일 미만: 오늘 간격 2개 이상이면 오늘 중앙값 임시
    val todayOnly = mapOf(
        QuitDomain.dayKey(fri) to listOf(ms(fri, 9), ms(fri, 10), ms(fri, 12)),
    )
    checkEq(
        "기록 부족 시 오늘 간격 임시(중앙값 1.5시간)",
        QuitDomain.shadowGapMs(todayOnly, nowFri15, zone), 90L * 60 * 1000,
    )
    checkEq(
        "오늘 간격 1개면 그림자 없음",
        QuitDomain.shadowGapMs(
            mapOf(QuitDomain.dayKey(fri) to listOf(ms(fri, 9), ms(fri, 10))),
            nowFri15, zone,
        ),
        null,
    )
    checkEq(
        "기록 없으면 그림자 없음",
        QuitDomain.shadowGapMs(emptyMap(), nowFri15, zone), null,
    )

    // --- 범위 말풍선 (사분위) ---
    // 직전 4일 15시 누적 [2,3,4,5]: q1=2.75, q3=4.25 -> 표기 2~5
    val rangeRecords = dayRecords(
        fri.minusDays(1) to listOf(9, 10, 11, 12, 13),
        fri.minusDays(2) to listOf(9, 10, 11, 12),
        fri.minusDays(3) to listOf(9, 10, 11),
        fri.minusDays(4) to listOf(9, 10),
        fri to listOf(9, 10, 11),
    )
    val range = QuitDomain.paceRange(rangeRecords, nowFri15, zone)
    check("범위 존재", range != null)
    check(
        "범위 사분위 값",
        range != null && kotlin.math.abs(range.first - 2.75) < 0.001 &&
            kotlin.math.abs(range.second - 4.25) < 0.001,
        "range=$range",
    )
    checkEq(
        "범위 말풍선 문구",
        QuitDomain.paceRangeText(rangeRecords, nowFri15, zone),
        "요즘 이쯤 2~5개비였어요 · 오늘 3개비",
    )
    checkEq(
        "기록 부족하면 범위 없음",
        QuitDomain.paceRangeText(twoDays, nowFri15, zone), null,
    )

    // --- 앉은 요즘의 나: 자세 + 히스테리시스 0.25 ---
    checkEq(
        "오늘 적으면 앞서 걷기",
        QuitDomain.pacePosture(-2.0, null), QuitDomain.PacePosture.AHEAD_WALK,
    )
    checkEq(
        "동률이면 나란히 걷기",
        QuitDomain.pacePosture(0.0, null), QuitDomain.PacePosture.BESIDE_WALK,
    )
    checkEq(
        "오늘 1개비 많으면 옆에서 앉기",
        QuitDomain.pacePosture(1.0, null), QuitDomain.PacePosture.BESIDE_SIT,
    )
    checkEq(
        "앉기는 0.75까지 유지(히스테리시스)",
        QuitDomain.pacePosture(0.8, QuitDomain.PacePosture.BESIDE_SIT),
        QuitDomain.PacePosture.BESIDE_SIT,
    )
    checkEq(
        "0.75 아래면 앉기 풀림",
        QuitDomain.pacePosture(0.7, QuitDomain.PacePosture.BESIDE_SIT),
        QuitDomain.PacePosture.BESIDE_WALK,
    )
    checkEq(
        "앞서 걷기는 차이 0까지 유지",
        QuitDomain.pacePosture(-0.1, QuitDomain.PacePosture.AHEAD_WALK),
        QuitDomain.PacePosture.AHEAD_WALK,
    )
    checkEq(
        "나란히에서 -0.1은 아직 나란히",
        QuitDomain.pacePosture(-0.1, QuitDomain.PacePosture.BESIDE_WALK),
        QuitDomain.PacePosture.BESIDE_WALK,
    )
    checkEq(
        "나란히에서 -0.25면 앞서 걷기",
        QuitDomain.pacePosture(-0.25, QuitDomain.PacePosture.BESIDE_WALK),
        QuitDomain.PacePosture.AHEAD_WALK,
    )

    // --- 손님 캐릭터 카드 ---
    val guest = NowPackage.guestCard("cloud", 0xFFAFD0EE.toInt(), "은상", "옆자리 비워 뒀어요")
    val guestCode = NowPackage.encodeGuest(guest)
    check("손님 카드 형식", guestCode.startsWith("MORAK-GUEST."), guestCode)
    checkEq("손님 카드 왕복", NowPackage.decodeGuest(guestCode), guest)
    val guestJson = String(
        QuitDomain.base64UrlDecode(guestCode.removePrefix("MORAK-GUEST."))!!,
        Charsets.UTF_8,
    )
    check(
        "손님 카드에 개수·시각·활동 없음",
        !guestJson.contains("count") && !guestJson.contains("time") &&
            !guestJson.contains("activity") && !guestJson.contains("records"),
        guestJson,
    )
    // 웹이 키를 다르게 써도 읽는다
    fun guestOf(json: String) =
        "MORAK-GUEST." + QuitDomain.base64UrlEncode(json.toByteArray(Charsets.UTF_8))
    checkEq(
        "손님 카드 관대 파싱(type/message/hex)",
        NowPackage.decodeGuest(guestOf(
            "{\"v\":1,\"type\":\"tteok\",\"color\":\"FAB9BE\"," +
                "\"name\":\"민지\",\"message\":\"놀러 왔어요\"}",
        )),
        NowPackage.GuestCard("tteok", 0xFFFAB9BE.toInt(), "민지", "놀러 왔어요"),
    )
    checkEq("손님 카드 깨진 코드 거부", NowPackage.decodeGuest("MORAK-GUEST.%%%"), null)
    checkEq("손님 카드 접두사 없으면 거부", NowPackage.decodeGuest(guestJson), null)
    checkEq(
        "손님 이름 길이 초과 거부",
        NowPackage.decodeGuest(guestOf(
            "{\"variant\":\"cloud\",\"name\":\"1234567890123\",\"line\":\"\"}",
        )),
        null,
    )
    checkEq(
        "손님 한마디 길이 초과 거부",
        NowPackage.decodeGuest(guestOf(
            "{\"variant\":\"cloud\",\"name\":\"은상\",\"line\":\"" +
                "가".repeat(41) + "\"}",
        )),
        null,
    )
    checkEq(
        "손님 종류 깨지면 거부",
        NowPackage.decodeGuest(guestOf(
            "{\"variant\":\"dragon\",\"name\":\"은상\",\"line\":\"\"}",
        )),
        null,
    )
    // 새 종류(찐빵/푸딩/감자/밤)도 손님 카드로 받을 수 있다
    listOf("bun", "pudding", "potato", "chestnut").forEach { variant ->
        val card = NowPackage.guestCard(variant, 0, "은상", "놀러 왔어요")
        checkEq(
            "손님 새 종류 왕복($variant)",
            NowPackage.decodeGuest(NowPackage.encodeGuest(card)),
            card,
        )
    }
    checkEq(
        "손님 코드 전체 길이 초과 거부",
        NowPackage.decodeGuest("MORAK-GUEST." + "A".repeat(700)), null,
    )
    // 24시간 만료
    val arrived = ms(fri, 10)
    check("손님 도착 직후 활성", NowPackage.guestActive(arrived, arrived))
    check(
        "손님 23시간 59분 활성",
        NowPackage.guestActive(arrived, arrived + 24L * 60 * 60 * 1000 - 60_000),
    )
    check(
        "손님 24시간 지나면 떠남",
        !NowPackage.guestActive(arrived, arrived + 24L * 60 * 60 * 1000),
    )
    checkEq(
        "손님 도착 라벨",
        NowPackage.guestArrivedLabel(fri), "12월 18일에 온 손님",
    )

    // --- 주민·시간대·계절·친밀감 ---
    checkEq("주민 3명", NowPackage.residents.size, 3)
    check(
        "주민 시그니처 서로 다름",
        NowPackage.residents.map { it.signature }.distinct().size == 3,
    )
    checkEq("점심 시간대", NowPackage.timeBand(12), NowPackage.TimeBand.LUNCH)
    checkEq("밤 시간대", NowPackage.timeBand(23), NowPackage.TimeBand.NIGHT)
    checkEq("겨울 계절", NowPackage.season(12), NowPackage.Season.WINTER)
    checkEq(
        "날짜 seed 한마디 결정적",
        NowPackage.dailyLine(fri, NowPackage.residents[0]),
        NowPackage.dailyLine(fri, NowPackage.residents[0]),
    )
    check(
        "한마디에 개수·흡연 언급 없음",
        NowPackage.residents.all { resident ->
            (resident.replies + resident.ballReactions)
                .none { it.contains("개비") || it.contains("담배") || it.contains("흡연") }
        },
    )
    checkEq("친밀감 단계 0", NowPackage.intimacyTier(0), 0)
    checkEq("친밀감 단계 1", NowPackage.intimacyTier(10), 1)
    checkEq("친밀감 단계 2", NowPackage.intimacyTier(30), 2)
    check(
        "친해질수록 공 되던지기 확률 상승",
        NowPackage.ballReturnChance(30) > NowPackage.ballReturnChance(0),
    )

    // --- 14일 재생 샘플: 기준이 내려간다 ---
    val sample = NowPackage.sampleReplayRecords(fri)
    val earlyFrame = NowPackage.replayFrame(sample, fri.minusDays(6), 15, zone)
    val lateFrame = NowPackage.replayFrame(sample, fri, 15, zone)
    check(
        "재생 기준 하락",
        earlyFrame.pace != null && lateFrame.pace != null &&
            lateFrame.pace!! < earlyFrame.pace!!,
        "early=${earlyFrame.pace} late=${lateFrame.pace}",
    )

    // --- 감연 캠페인 온/오프·마이그레이션 ---
    // 신규(저장값 없음)는 기본 OFF, 기존 감연/금연 사용자만 켜짐 유지.
    check("신규 사용자 캠페인 기본 OFF", !QuitDomain.campaignOn(null, null))
    check("기존 감연 사용자 켜짐 유지", QuitDomain.campaignOn(null, "reduce"))
    check("기존 금연 사용자 켜짐 유지", QuitDomain.campaignOn(null, "quit"))
    check(
        "기존 메신저 전용은 꺼짐 유지",
        !QuitDomain.campaignOn(null, "messenger"),
    )
    check(
        "저장된 토글 OFF가 옛 감연 모드보다 우선",
        !QuitDomain.campaignOn(false, "reduce"),
    )
    check(
        "저장된 토글 ON이 옛 메신저 전용보다 우선",
        QuitDomain.campaignOn(true, "messenger"),
    )
    checkEq(
        "캠페인 OFF면 금연 구분이 남아 있어도 메신저 전용",
        QuitDomain.effectiveMode(false, "quit"), QuitMode.MESSENGER,
    )
    checkEq(
        "캠페인 ON + 금연 구분 복원",
        QuitDomain.effectiveMode(true, "quit"), QuitMode.QUIT,
    )
    checkEq(
        "캠페인 ON + 구분 없음이면 감연 기본",
        QuitDomain.effectiveMode(true, null), QuitMode.REDUCE,
    )
    checkEq(
        "캠페인 ON + 옛 메신저 전용이면 감연 기본",
        QuitDomain.effectiveMode(true, "messenger"), QuitMode.REDUCE,
    )

    // --- 설정 탭 위계 판정 ---
    checkEq(
        "탭 순서 앱과 같은 홈/그룹/캐릭터/기록/프로필",
        OverlayLogic.settingsTabOrderKeys(messengerOnly = false),
        listOf("HOME", "GROUP", "CHARACTER", "RECORD", "PROFILE"),
    )
    checkEq(
        "캠페인 OFF여도 기록 탭 있음(대화 기록 표시)",
        OverlayLogic.settingsTabOrderKeys(messengerOnly = true),
        listOf("HOME", "GROUP", "CHARACTER", "RECORD", "PROFILE"),
    )
    checkEq(
        "기본 탭 홈",
        OverlayLogic.defaultSettingsTabKey(messengerOnly = false), "HOME",
    )
    checkEq(
        "캠페인 OFF 기본 탭도 홈",
        OverlayLogic.defaultSettingsTabKey(messengerOnly = true), "HOME",
    )
    val plusAt = ms(fri, 15, 0)
    check(
        "+1 직후 주민 말풍선 멈춤",
        !OverlayLogic.residentBubbleAllowed(plusAt + 1_000, 0L, plusAt, quiet = false),
    )
    check(
        "+1 후 조용한 구간 지나면 말풍선 허용",
        OverlayLogic.residentBubbleAllowed(
            plusAt + OverlayLogic.RESIDENT_QUIET_AFTER_PLUS_MS, 0L, plusAt,
            quiet = false,
        ),
    )
    check(
        "주민 말풍선 45초 간격 안이면 막음",
        !OverlayLogic.residentBubbleAllowed(
            plusAt + 60_000, plusAt + 30_000, 0L, quiet = false,
        ),
    )
    check(
        "주민 말풍선 45초 지나면 허용",
        OverlayLogic.residentBubbleAllowed(
            plusAt + 75_000, plusAt + 30_000, 0L, quiet = false,
        ),
    )
    check(
        "조용히 모드면 주민 말풍선 없음",
        !OverlayLogic.residentBubbleAllowed(plusAt, 0L, 0L, quiet = true),
    )
    check(
        "고유행동 90초 간격 안이면 막음",
        !OverlayLogic.signatureAllowed(plusAt + 60_000, plusAt, 0L, quiet = false),
    )
    check(
        "고유행동 90초 지나면 허용",
        OverlayLogic.signatureAllowed(plusAt + 90_000, plusAt, 0L, quiet = false),
    )
    check(
        "+1 직후 고유행동도 멈춤",
        !OverlayLogic.signatureAllowed(plusAt + 500, 0L, plusAt, quiet = false),
    )
    val normalStep = OverlayLogic.pacemakerStepPx(100f, 20f, plusAt, 0L)
    val easeStep = OverlayLogic.pacemakerStepPx(100f, 20f, plusAt + 300, plusAt)
    check("페이스메이커 +1 직후 더 또렷하게 이동", easeStep > normalStep,
        "normal=$normalStep ease=$easeStep")
    check(
        "페이스메이커 이동은 남은 거리 초과 없음",
        OverlayLogic.pacemakerStepPx(3f, 20f, plusAt + 300, plusAt) <= 3f,
    )
    check(
        "페이스메이커 이징 구간 지나면 평소 속도",
        OverlayLogic.pacemakerStepPx(
            100f, 20f, plusAt + OverlayLogic.PACE_EASE_AFTER_PLUS_MS, plusAt,
        ) == normalStep,
    )
    check(
        "캠페인 패널이어도 채팅 입력칸 바로 보임",
        !OverlayLogic.chatCollapsedByDefault(quitPanelVisible = true),
    )
    check(
        "캠페인 OFF·가림이면 채팅 펼침 기본",
        !OverlayLogic.chatCollapsedByDefault(quitPanelVisible = false),
    )

    println("----")
    println("$checks checks, $failures failures")
    if (failures > 0) kotlin.system.exitProcess(1)
}
