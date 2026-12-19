package com.morakmorak.overlay

import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.roundToInt

/** 날짜 키 -> 그날 +1 시각 목록. 날짜가 있으면 기록된 날(빈 목록=기록된 0), 없으면 미기록일. */
typealias QuitRecords = Map<String, List<Long>>

/**
 * 감연 캠페인 안에서의 구분. 감연/금연은 동작이 같고 문구만 다르다.
 * 메신저 전용은 캠페인이 꺼진 상태로, 감연 층 전체가 없다.
 * 기본은 캐릭터 메신저이고 캠페인은 설정에서 켜는 선택 기능이다.
 */
enum class QuitMode { REDUCE, QUIT, MESSENGER }

/**
 * 감연 카운터·페이스 계산 순수 함수 (QUIT_PLAN.md §2.2, §5.5).
 * Android에 의존하지 않아 단위 테스트로 경계값을 검증할 수 있다.
 *
 * 기록 표현: 날짜 키("yyyy-MM-dd", 로컬) -> 그날 +1 시각 목록(epoch ms).
 * 맵에 날짜가 있으면 "기록된 날"(목록이 비어 있으면 기록된 0개비),
 * 없으면 "미기록일"이다. 개수는 목록 크기에서 파생한다.
 */
object QuitDomain {

    /** 페이스 기준을 만드는 기간(일). 오늘은 제외하고 직전 14일을 본다. */
    const val PACE_WINDOW_DAYS = 14

    /** 기록된 날이 이만큼 쌓이기 전에는 페이스메이커가 나타나지 않는다. */
    const val PACE_MIN_RECORDED_DAYS = 3

    /** 앞뒤 거리 상한(캐릭터 너비 단위). */
    const val MAX_DISTANCE_WIDTHS = 4.0

    /** 연타 방지 시간(ms). 같은 버튼은 이 시간 동안 다시 눌리지 않는다. */
    const val DEBOUNCE_MS = 800L

    // ---------- 감연 캠페인 온/오프와 마이그레이션 ----------
    //
    // 기본은 메신저(캠페인 OFF)다. 캠페인 토글이 생기기 전 버전에서
    // 감연(reduce)/금연(quit) 모드를 쓰던 기존 사용자만 켜짐으로
    // 이어지고, 메신저 전용이었거나 모드를 고른 적 없는 신규 사용자는
    // 꺼짐으로 시작한다. 기록 유무만으로는 켜지 않는다(기록은 어느
    // 경우에도 지우지 않고 그대로 보존한다).

    /**
     * 캠페인 켜짐 여부. 저장된 토글이 있으면 그 값을 그대로 쓰고,
     * 없으면(마이그레이션 전) 옛 모드가 감연/금연일 때만 켜짐이다.
     */
    fun campaignOn(storedCampaignOn: Boolean?, storedModeRaw: String?): Boolean =
        storedCampaignOn ?: (storedModeRaw == "reduce" || storedModeRaw == "quit")

    /**
     * 실제로 동작할 모드. 캠페인이 꺼져 있으면 저장된 감연/금연 구분과
     * 무관하게 메신저 전용이다(구분은 저장소에 남아 다시 켤 때 복원된다).
     * 켜져 있는데 구분이 없거나 메신저 전용으로 남아 있으면 감연이 기본이다.
     */
    fun effectiveMode(campaignOn: Boolean, storedModeRaw: String?): QuitMode =
        if (!campaignOn) QuitMode.MESSENGER
        else if (storedModeRaw == "quit") QuitMode.QUIT
        else QuitMode.REDUCE

    fun dayKey(date: LocalDate): String = date.toString()

    fun todayKey(nowMs: Long, zone: ZoneId): String =
        dayKey(Instant.ofEpochMilli(nowMs).atZone(zone).toLocalDate())

    /** 오늘 개수. 미기록이면 null, 기록된 0이면 0. */
    fun todayCount(records: QuitRecords, nowMs: Long, zone: ZoneId): Int? =
        records[todayKey(nowMs, zone)]?.size

    fun countOn(records: QuitRecords, date: LocalDate): Int? = records[dayKey(date)]?.size

    fun timesOn(records: QuitRecords, date: LocalDate): List<Long>? = records[dayKey(date)]

    /**
     * +1: 지금 시각으로만 찍는다(소급 입력 없음). 오늘 기록이 없으면
     * 오늘을 기록된 날로 만들면서 첫 시각을 넣는다. 상한은 없다.
     */
    fun plus(records: QuitRecords, nowMs: Long, zone: ZoneId): QuitRecords {
        val key = todayKey(nowMs, zone)
        val next = records.toMutableMap()
        next[key] = ((records[key] ?: emptyList()) + nowMs).sorted()
        return next
    }

    /**
     * -1: 오늘의 가장 최근 +1 시각 하나를 지운다.
     * 오늘이 미기록이거나 이미 0이면 아무것도 바꾸지 않는다(무반응).
     * 자정이 지나면 어제는 확정이라 어제 기록은 건드리지 않는다.
     * +1 후 -1로 0이 되면 날짜가 남아 "기록된 0"이 된다.
     */
    fun minus(records: QuitRecords, nowMs: Long, zone: ZoneId): QuitRecords {
        val key = todayKey(nowMs, zone)
        val times = records[key] ?: return records
        if (times.isEmpty()) return records
        val next = records.toMutableMap()
        next[key] = times.dropLast(1)
        return next
    }

    /** 마지막 +1 시각(오늘). 오늘 기록이 없거나 0개비면 null. */
    fun lastPlusToday(records: QuitRecords, nowMs: Long, zone: ZoneId): Long? =
        records[todayKey(nowMs, zone)]?.maxOrNull()

    /** 직전 [PACE_WINDOW_DAYS]일(오늘 제외) 중 기록된 날 수. */
    fun recordedDaysInWindow(records: QuitRecords, nowMs: Long, zone: ZoneId): Int {
        val today = Instant.ofEpochMilli(nowMs).atZone(zone).toLocalDate()
        return windowDates(today).count { dayKey(it) in records }
    }

    private fun windowDates(today: LocalDate): List<LocalDate> =
        (1..PACE_WINDOW_DAYS).map { today.minusDays(it.toLong()) }

    private fun isWeekend(date: LocalDate): Boolean =
        date.dayOfWeek == DayOfWeek.SATURDAY || date.dayOfWeek == DayOfWeek.SUNDAY

    /**
     * 같은 시각 누적 개수를 평일/주말로 나눈 표본. 블렌딩과 범위 계산이
     * 같은 표본을 쓰도록 한곳에서 만든다.
     */
    private data class PaceSamples(
        val sameKind: List<Int>,
        val otherKind: List<Int>,
    )

    private fun paceSamples(
        records: QuitRecords, nowMs: Long, zone: ZoneId,
    ): PaceSamples? {
        val now = Instant.ofEpochMilli(nowMs).atZone(zone)
        val today = now.toLocalDate()
        val recorded = windowDates(today).filter { dayKey(it) in records }
        if (recorded.size < PACE_MIN_RECORDED_DAYS) return null
        val nowSecondOfDay = now.toLocalTime().toSecondOfDay()
        fun cumulativeOf(dates: List<LocalDate>): List<Int> = dates.map { date ->
            records.getValue(dayKey(date)).count { ms ->
                Instant.ofEpochMilli(ms).atZone(zone).toLocalTime().toSecondOfDay() <=
                    nowSecondOfDay
            }
        }
        val same = recorded.filter { isWeekend(it) == isWeekend(today) }
        val other = recorded.filter { isWeekend(it) != isWeekend(today) }
        return PaceSamples(cumulativeOf(same), cumulativeOf(other))
    }

    /**
     * 표본 수 가중 블렌딩: 같은 종류(평일/주말) 표본은 1표씩,
     * 다른 종류 표본은 0.5표씩 세어 두 중앙값을 섞는다.
     * 예전 하드 스위치(같은 종류 3일 이상이면 그날들만)는 경계에서
     * 기준이 점프했지만, 블렌딩은 표본이 쌓일수록 부드럽게 기운다.
     */
    private fun blend(sameValue: Double?, sameCount: Int,
                      otherValue: Double?, otherCount: Int): Double? {
        val sameWeight = sameCount.toDouble()
        val otherWeight = otherCount * 0.5
        return when {
            sameValue != null && otherValue != null ->
                (sameValue * sameWeight + otherValue * otherWeight) /
                    (sameWeight + otherWeight)
            sameValue != null -> sameValue
            else -> otherValue
        }
    }

    /**
     * "요즘 이쯤" 기준: 직전 14일 중 기록된 날들의, 지금과 같은 시각까지의
     * 누적 개수 중앙값을 평일/주말 표본 수로 블렌딩한 값.
     * 미기록일은 제외하고 기록된 0은 포함한다.
     * 기록된 날이 3일 미만이면 null(요즘의 나는 등장하지 않는다).
     */
    fun pace(records: QuitRecords, nowMs: Long, zone: ZoneId): Double? {
        val samples = paceSamples(records, nowMs, zone) ?: return null
        return blend(
            sameValue = samples.sameKind.takeIf { it.isNotEmpty() }?.let { median(it) },
            sameCount = samples.sameKind.size,
            otherValue = samples.otherKind.takeIf { it.isNotEmpty() }?.let { median(it) },
            otherCount = samples.otherKind.size,
        )
    }

    /** 사분위수(선형 보간). 빈 목록이면 null. */
    fun quartile(values: List<Int>, q: Double): Double? {
        if (values.isEmpty()) return null
        val sorted = values.sorted()
        if (sorted.size == 1) return sorted[0].toDouble()
        val pos = q.coerceIn(0.0, 1.0) * (sorted.size - 1)
        val lo = pos.toInt()
        val hi = minOf(lo + 1, sorted.size - 1)
        val frac = pos - lo
        return sorted[lo] * (1.0 - frac) + sorted[hi] * frac
    }

    /**
     * 요즘 이쯤의 범위(1~3사분위 블렌딩). 거짓 정밀도("5개비") 대신
     * "4~6개비"처럼 보여 속이기 유인과 실패감을 낮춘다.
     * 기록 3일 미만이면 null.
     */
    fun paceRange(
        records: QuitRecords, nowMs: Long, zone: ZoneId,
    ): Pair<Double, Double>? {
        val samples = paceSamples(records, nowMs, zone) ?: return null
        fun blendedQuartile(q: Double): Double? = blend(
            sameValue = quartile(samples.sameKind, q),
            sameCount = samples.sameKind.size,
            otherValue = quartile(samples.otherKind, q),
            otherCount = samples.otherKind.size,
        )
        val lo = blendedQuartile(0.25) ?: return null
        val hi = blendedQuartile(0.75) ?: return null
        return minOf(lo, hi) to maxOf(lo, hi)
    }

    /**
     * 범위 표기: "요즘 이쯤 4~6개비였어요 · 오늘 3개비".
     * 범위가 한 값으로 모이면 "요즘 이쯤 4개비였어요"로 줄인다.
     * 기준이 없으면 null.
     */
    fun paceRangeText(
        records: QuitRecords, nowMs: Long, zone: ZoneId,
    ): String? {
        val range = paceRange(records, nowMs, zone) ?: return null
        val lo = kotlin.math.floor(range.first).toInt()
        val hi = kotlin.math.ceil(range.second).toInt()
        val rangeText = if (lo >= hi) "${hi}개비" else "$lo~${hi}개비"
        val today = todayCount(records, nowMs, zone)
        val todayText = if (today == null) "오늘 아직 기록이 없어요"
        else "오늘 ${today}개비"
        return "요즘 이쯤 ${rangeText}였어요 · $todayText"
    }

    // ---------- 그림자 발자국 (시간 축 참조점) ----------

    /**
     * "요즘 간격": 최근 14일 기록일의 일별 중앙 간격(하루 안 간격만)들의
     * 중앙값(ms). 기록일이 3일 미만이면 오늘 간격이 2개 이상일 때
     * 오늘 중앙 간격을 임시로 쓴다. 재료가 없으면 null.
     * 미니 패널 안에서만 흐릿한 발자국으로 보이고, 숫자·카운트다운·
     * 문구는 붙지 않는다. 목표 시간으로 읽히지 않게 판정 색도 없다.
     */
    fun shadowGapMs(records: QuitRecords, nowMs: Long, zone: ZoneId): Long? {
        val today = Instant.ofEpochMilli(nowMs).atZone(zone).toLocalDate()
        val recorded = windowDates(today).filter { dayKey(it) in records }
        fun dailyMedianGap(times: List<Long>): Double? {
            val sorted = times.sorted()
            if (sorted.size < 2) return null
            val gaps = sorted.zipWithNext { a, b -> (b - a).toDouble() }
            return medianDouble(gaps)
        }
        if (recorded.size >= PACE_MIN_RECORDED_DAYS) {
            val daily = recorded.mapNotNull {
                dailyMedianGap(records.getValue(dayKey(it)))
            }
            if (daily.isNotEmpty()) return medianDouble(daily).roundToInt().toLong()
        }
        // 기록 3일 전(또는 간격 재료가 없는 경우): 오늘 간격 2개부터 임시 표시.
        val todayTimes = records[dayKey(today)]?.sorted() ?: return null
        if (todayTimes.size < 3) return null
        return dailyMedianGap(todayTimes)?.roundToInt()?.toLong()
    }

    fun medianDouble(values: List<Double>): Double {
        if (values.isEmpty()) return 0.0
        val sorted = values.sorted()
        val mid = sorted.size / 2
        return if (sorted.size % 2 == 1) sorted[mid]
        else (sorted[mid - 1] + sorted[mid]) / 2.0
    }

    // ---------- 앉은 요즘의 나 (3상태 자세) ----------

    enum class PacePosture { AHEAD_WALK, BESIDE_WALK, BESIDE_SIT }

    /** 자세 전환 히스테리시스 폭(개비). 경계에서 자세가 떨리지 않게 한다. */
    const val POSTURE_HYSTERESIS = 0.25

    /**
     * 차이(오늘 - 기준)에 따른 자세.
     * - 오늘 적음(차이 음수): 앞서 걷기(기존 거리 규칙 그대로)
     * - 동률 부근: 나란히 걷기
     * - 오늘 많음(차이 >= 1): 옆에서 앉기. 뒤로 물러나거나 색이
     *   바뀌는 벌주기 연출은 없다. 앉은 모습으로만 3상태를 구분한다.
     * 히스테리시스 0.25: 앉기는 차이 0.75 아래로 내려갈 때 풀리고,
     * 앞서 걷기는 차이 0을 넘을 때 나란히로 돌아온다.
     */
    fun pacePosture(diffTodayMinusPace: Double, previous: PacePosture?): PacePosture {
        val diff = diffTodayMinusPace
        return when {
            previous == PacePosture.BESIDE_SIT &&
                diff >= 1.0 - POSTURE_HYSTERESIS -> PacePosture.BESIDE_SIT
            diff >= 1.0 -> PacePosture.BESIDE_SIT
            previous == PacePosture.AHEAD_WALK && diff <= 0.0 ->
                PacePosture.AHEAD_WALK
            diff <= -POSTURE_HYSTERESIS -> PacePosture.AHEAD_WALK
            else -> PacePosture.BESIDE_WALK
        }
    }

    fun median(values: List<Int>): Double {
        if (values.isEmpty()) return 0.0
        val sorted = values.sorted()
        val mid = sorted.size / 2
        return if (sorted.size % 2 == 1) {
            sorted[mid].toDouble()
        } else {
            (sorted[mid - 1] + sorted[mid]) / 2.0
        }
    }

    /**
     * 페이스메이커 퇴장 여부 (3플랫폼 통일식, QUIT_PLAN §2.4):
     * "기준 중앙값이 0이 되면 옆에 앉아 졸고, 그 상태가 7일 이어지면 사라진다."
     *
     * 구체식: 지난 7일 각각에 대해, 그날의 **지금과 같은 시각** 시점의
     * 기준 중앙값([pace], 직전 14일 같은 시각 누적 중앙값)이 0.0이면
     * 그날은 "졸기 상태"로 센다. 7일 모두 졸기 상태면 퇴장이다.
     * 하루 끝 기준이 아니다 — 저녁에만 피우는 기록은 아침에는 기준이
     * 0이라 졸고, 저녁에는 기준이 올라와 다시 걷는다.
     * 기록이 부족해 어느 하루라도 기준이 없으면(null) 퇴장하지 않는다.
     * 졸업 연출은 없고 조용히 사라진다. 금연 모드도 같은 식이다.
     */
    fun pacemakerRetired(records: QuitRecords, nowMs: Long, zone: ZoneId): Boolean {
        val now = Instant.ofEpochMilli(nowMs).atZone(zone)
        val today = now.toLocalDate()
        val time = now.toLocalTime()
        return (1..7).all { back ->
            val date = today.minusDays(back.toLong())
            val sameTimeMs = date.atTime(time).atZone(zone).toInstant().toEpochMilli()
            pace(records, sameTimeMs, zone) == 0.0
        }
    }

    /** 졸기 상태인지: 지금 기준 중앙값이 0이면 옆에 앉아 졸고, 7일 이어지면 퇴장. */
    fun pacemakerDozing(records: QuitRecords, nowMs: Long, zone: ZoneId): Boolean =
        pace(records, nowMs, zone) == 0.0

    /**
     * 개수 차 -> 앞뒤 거리(캐릭터 너비 단위).
     * 기준이 오늘보다 많을 때만 그만큼 앞서고(상한 4, 0.5 단위 유지),
     * 동률·오늘 많음이면 0(옆에 나란히)을 돌려준다.
     */
    fun distanceWidths(pace: Double, todayCount: Int): Double {
        val diff = pace - todayCount
        return if (diff <= 0.0) 0.0 else minOf(diff, MAX_DISTANCE_WIDTHS)
    }

    /** 말풍선·한 줄 표기용 반올림 개수. */
    fun roundedCount(pace: Double): Int = pace.roundToInt()

    /**
     * 평소 평균: 기록된 날만으로 낸다. 오늘은 아직 하루가 끝나지 않아
     * 제외하고, 지난 기록일이 없으면 오늘 기록만으로 낸다.
     * 기록된 날이 아예 없으면 null.
     */
    fun averageRecorded(records: QuitRecords, nowMs: Long, zone: ZoneId): Double? {
        val today = todayKey(nowMs, zone)
        val past = records.filterKeys { it != today }.values
        val base = if (past.isNotEmpty()) past else records.values
        if (base.isEmpty()) return null
        return base.sumOf { it.size }.toDouble() / base.size
    }

    /** "마지막 개비로부터 1시간 20분" 표기. 1분 미만은 "방금". */
    fun sinceLastText(lastMs: Long, nowMs: Long): String {
        val minutes = ((nowMs - lastMs).coerceAtLeast(0L)) / 60_000L
        return when {
            minutes < 1L -> "마지막 개비로부터 방금"
            minutes < 60L -> "마지막 개비로부터 ${minutes}분"
            else -> {
                val h = minutes / 60
                val m = minutes % 60
                if (m == 0L) "마지막 개비로부터 ${h}시간"
                else "마지막 개비로부터 ${h}시간 ${m}분"
            }
        }
    }

    // ---------- 내보내기 / 가져오기 (3플랫폼 공통 스키마) ----------
    //
    // 공통 스키마: "MORAK2." + base64url(JSON, 패딩 없음).
    // JSON 최상위: {v:2, exportedAt, quit:{mode, shareCount, paceVisible,
    //   records:{날짜:[시각ms...]}}, profile:{name, ...}}.
    // 웹/데스크톱도 같은 스키마로 맞춘다. 기록된 0인 날은 빈 배열로
    // 남아 미기록(키 없음)과 구분된다.
    // 하위호환으로 읽는 구 형식:
    //  - Android 구 내보내기 "MORAK-QUIT-1;날짜:시각,시각;..."
    //  - 웹 구 MORAK2 (최상위 days/settings/profile)
    //  - 데스크톱 구 MORAK2 ({v:2, data:{days, mode, ...}})
    // 파싱에 실패하면 null을 돌려준다. 호출부는 null이면 아무것도
    // 바꾸지 않고 실패로 표시해야 한다(조용한 리셋·성공 오표시 금지).

    const val EXPORT_PREFIX = "MORAK2."
    const val LEGACY_ANDROID_PREFIX = "MORAK-QUIT-1;"

    /** 가져오기 결과. null 필드는 코드에 없어 기존 설정을 유지하라는 뜻. */
    data class ImportedData(
        val records: QuitRecords,
        val mode: QuitMode? = null,
        val shareCount: Boolean? = null,
        val paceVisible: Boolean? = null,
        val paceNameplateVisible: Boolean? = null,
        val profileName: String? = null,
        val profileVariant: String? = null,
    )

    fun modeToRaw(mode: QuitMode): String = when (mode) {
        QuitMode.REDUCE -> "reduce"
        QuitMode.QUIT -> "quit"
        QuitMode.MESSENGER -> "messenger"
    }

    fun modeFromRaw(raw: String?): QuitMode? = when (raw) {
        "reduce" -> QuitMode.REDUCE
        "quit" -> QuitMode.QUIT
        "messenger" -> QuitMode.MESSENGER
        else -> null
    }

    /**
     * 공통 스키마 내보내기 코드. [paceVisible]은 요즘의 나 표시 토글,
     * 프로필은 이름·캐릭터 종류까지만 담는다(가능한 범위).
     */
    fun exportCode(
        records: QuitRecords,
        mode: QuitMode = QuitMode.MESSENGER,
        shareCount: Boolean = false,
        paceVisible: Boolean = true,
        paceNameplateVisible: Boolean = true,
        profileName: String? = null,
        profileVariant: String? = null,
        exportedAtMs: Long = System.currentTimeMillis(),
    ): String {
        val recordsJson = records.entries.sortedBy { it.key }.joinToString(",") { (date, times) ->
            "${jsonString(date)}:[${times.sorted().joinToString(",")}]"
        }
        val profileParts = mutableListOf<String>()
        if (!profileName.isNullOrBlank()) {
            profileParts += "\"name\":${jsonString(profileName)}"
        }
        if (!profileVariant.isNullOrBlank()) {
            profileParts += "\"variant\":${jsonString(profileVariant)}"
        }
        val json = "{\"v\":2," +
            "\"exportedAt\":${jsonString(Instant.ofEpochMilli(exportedAtMs).toString())}," +
            "\"quit\":{\"mode\":${jsonString(modeToRaw(mode))}," +
            "\"shareCount\":$shareCount,\"paceVisible\":$paceVisible," +
            "\"paceNameplateVisible\":$paceNameplateVisible," +
            "\"records\":{$recordsJson}}," +
            "\"profile\":{${profileParts.joinToString(",")}}}"
        return EXPORT_PREFIX + base64UrlEncode(json.toByteArray(Charsets.UTF_8))
    }

    /**
     * 가져오기 코드 파싱. 공통 스키마와 구 형식을 읽고, 조금이라도
     * 깨졌으면(접두사·base64·JSON·날짜·시각·모드) null을 돌려준다.
     * 빈 기록({})은 유효한 코드로 본다(기록 없는 기기에서 내보낸 경우).
     */
    fun importCode(code: String): ImportedData? {
        val trimmed = code.trim()
        return when {
            trimmed.startsWith(LEGACY_ANDROID_PREFIX) ->
                parseLegacyAndroid(trimmed.removePrefix(LEGACY_ANDROID_PREFIX))
            trimmed.startsWith(EXPORT_PREFIX) -> {
                val bytes = base64UrlDecode(trimmed.removePrefix(EXPORT_PREFIX))
                    ?: return null
                val root = MiniJson.parse(String(bytes, Charsets.UTF_8)) as? Map<*, *>
                    ?: return null
                parseMorak2(root)
            }
            else -> null
        }
    }

    private fun parseMorak2(root: Map<*, *>): ImportedData? {
        if ((root["v"] as? Number)?.toInt() != 2) return null
        val quit = root["quit"] as? Map<*, *>
        if (quit != null) {
            // 공통 스키마. quit.records가 없거나 깨지면 실패다.
            val records = parseRecords(quit["records"]) ?: return null
            val modeRaw = quit["mode"]
            val mode = if (modeRaw == null) null
            else modeFromRaw(modeRaw as? String) ?: return null
            val profile = root["profile"] as? Map<*, *>
            return ImportedData(
                records = records,
                mode = mode,
                shareCount = quit["shareCount"] as? Boolean,
                paceVisible = (quit["paceVisible"] as? Boolean)
                    ?: (quit["pacemakerOn"] as? Boolean),
                paceNameplateVisible = quit["paceNameplateVisible"] as? Boolean,
                profileName = (profile?.get("name") as? String)?.takeIf { it.isNotBlank() },
                profileVariant = (profile?.get("variant") as? String)
                    ?.takeIf { it.isNotBlank() },
            )
        }
        val data = root["data"] as? Map<*, *>
        if (data != null) {
            // 데스크톱 구 형식: {v:2, data:{days:{날짜:[시각]}, mode, ...}}
            val records = parseRecords(data["days"]) ?: return null
            val modeRaw = data["mode"]
            val mode = if (modeRaw == null) null
            else modeFromRaw(modeRaw as? String) ?: return null
            return ImportedData(
                records = records,
                mode = mode,
                shareCount = data["shareCount"] as? Boolean,
                paceVisible = data["pacemakerOn"] as? Boolean,
                paceNameplateVisible = data["pacemakerNameplate"] as? Boolean,
                profileName = (data["myName"] as? String)?.takeIf { it.isNotBlank() },
            )
        }
        if (root["days"] is Map<*, *>) {
            // 웹 구 형식: 최상위 days{날짜:{times:[시각]}}, settings, profile
            val days = root["days"] as Map<*, *>
            val records = mutableMapOf<String, List<Long>>()
            for ((key, value) in days) {
                val date = key as? String ?: return null
                if (!isValidDateKey(date)) return null
                val day = value as? Map<*, *> ?: return null
                val times = parseTimes(day["times"]) ?: return null
                records[date] = times
            }
            val settings = root["settings"] as? Map<*, *>
            val modeRaw = settings?.get("mode")
            val mode = if (modeRaw == null) null
            else modeFromRaw(modeRaw as? String) ?: return null
            val profile = root["profile"] as? Map<*, *>
            return ImportedData(
                records = records,
                mode = mode,
                shareCount = settings?.get("shareCount") as? Boolean,
                paceVisible = (settings?.get("pacemaker") as? Boolean)
                    ?: (settings?.get("paceVisible") as? Boolean),
                paceNameplateVisible = settings?.get("pacemakerNameplate") as? Boolean,
                profileName = (profile?.get("name") as? String)?.takeIf { it.isNotBlank() },
            )
        }
        return null
    }

    /** {날짜:[시각ms...]} 검증. 하나라도 깨지면 null. */
    private fun parseRecords(raw: Any?): QuitRecords? {
        val map = raw as? Map<*, *> ?: return null
        val out = mutableMapOf<String, List<Long>>()
        for ((key, value) in map) {
            val date = key as? String ?: return null
            if (!isValidDateKey(date)) return null
            out[date] = parseTimes(value) ?: return null
        }
        return out
    }

    private fun parseTimes(raw: Any?): List<Long>? {
        val list = raw as? List<*> ?: return null
        val times = mutableListOf<Long>()
        for (item in list) {
            val n = item as? Number ?: return null
            val ms = n.toLong()
            if (ms <= 0L || n.toDouble() != ms.toDouble()) return null
            times += ms
        }
        return times.sorted()
    }

    private fun isValidDateKey(key: String): Boolean =
        runCatching { LocalDate.parse(key).toString() == key }.getOrDefault(false)

    /** Android 구 내보내기: "날짜:시각,시각;날짜:;" (빈 시각=기록된 0). */
    private fun parseLegacyAndroid(body: String): ImportedData? {
        if (body.isBlank()) return ImportedData(records = emptyMap())
        val records = mutableMapOf<String, List<Long>>()
        for (entry in body.split(";")) {
            if (entry.isBlank()) continue
            val parts = entry.split(":", limit = 2)
            if (parts.size != 2 || !isValidDateKey(parts[0])) return null
            val times = if (parts[1].isBlank()) {
                emptyList()
            } else {
                parts[1].split(",").map { it.trim().toLongOrNull() ?: return null }
                    .also { list -> if (list.any { it <= 0L }) return null }
                    .sorted()
            }
            records[parts[0]] = times
        }
        return ImportedData(records = records)
    }

    /**
     * 가져오기 병합: 날짜별로 기존·가져온 시각의 합집합(중복 제거)을
     * 남겨 어느 쪽 기록도 잃지 않는다. 설정·모드는 호출부가
     * [ImportedData]의 non-null 값으로 덮는다.
     */
    fun mergeRecords(local: QuitRecords, imported: QuitRecords): QuitRecords {
        val out = local.toMutableMap()
        for ((date, times) in imported) {
            val existing = out[date]
            out[date] = if (existing == null) times.sorted()
            else (existing + times).distinct().sorted()
        }
        return out
    }

    // ---------- base64url / JSON 최소 구현 (Android 비의존, 테스트 가능) ----------

    private const val B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"

    fun base64UrlEncode(bytes: ByteArray): String {
        val sb = StringBuilder()
        var i = 0
        while (i < bytes.size) {
            val b0 = bytes[i].toInt() and 0xFF
            val b1 = if (i + 1 < bytes.size) bytes[i + 1].toInt() and 0xFF else 0
            val b2 = if (i + 2 < bytes.size) bytes[i + 2].toInt() and 0xFF else 0
            sb.append(B64[b0 shr 2])
            sb.append(B64[((b0 and 3) shl 4) or (b1 shr 4)])
            if (i + 1 < bytes.size) sb.append(B64[((b1 and 15) shl 2) or (b2 shr 6)])
            if (i + 2 < bytes.size) sb.append(B64[b2 and 63])
            i += 3
        }
        return sb.toString()
    }

    fun base64UrlDecode(text: String): ByteArray? {
        val clean = text.trim().trimEnd('=')
        if (clean.isEmpty() || clean.length % 4 == 1) return null
        val out = mutableListOf<Byte>()
        var acc = 0
        var bits = 0
        for (c in clean) {
            val v = B64.indexOf(c)
            if (v < 0) return null
            acc = (acc shl 6) or v
            bits += 6
            if (bits >= 8) {
                bits -= 8
                out += ((acc shr bits) and 0xFF).toByte()
            }
        }
        return out.toByteArray()
    }

    private fun jsonString(s: String): String {
        val sb = StringBuilder("\"")
        for (c in s) {
            when (c) {
                '"' -> sb.append("\\\"")
                '\\' -> sb.append("\\\\")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                else -> if (c.code < 0x20) {
                    sb.append("\\u").append(c.code.toString(16).padStart(4, '0'))
                } else sb.append(c)
            }
        }
        return sb.append('"').toString()
    }
}

/** 가져오기 JSON 파싱용 최소 재귀 하강 파서. 깨진 입력은 null. */
private object MiniJson {
    fun parse(text: String): Any? {
        val p = Parser(text)
        val value = p.value() ?: return null
        p.skipWs()
        return if (p.atEnd()) value else null
    }

    private class Parser(private val s: String) {
        private var i = 0
        fun atEnd(): Boolean = i >= s.length
        fun skipWs() { while (i < s.length && s[i] in " \t\n\r") i++ }

        fun value(): Any? {
            skipWs()
            if (i >= s.length) return null
            return when (s[i]) {
                '{' -> obj()
                '[' -> arr()
                '"' -> str()
                't' -> literal("true", true)
                'f' -> literal("false", false)
                'n' -> literal("null", NULL)
                else -> number()
            }
        }

        private fun literal(word: String, v: Any): Any? =
            if (s.startsWith(word, i)) { i += word.length; v } else null

        private fun obj(): Map<String, Any?>? {
            i++ // {
            val out = mutableMapOf<String, Any?>()
            skipWs()
            if (i < s.length && s[i] == '}') { i++; return out }
            while (true) {
                skipWs()
                val key = str() ?: return null
                skipWs()
                if (i >= s.length || s[i] != ':') return null
                i++
                val v = value() ?: return null
                out[key] = if (v === NULL) null else v
                skipWs()
                if (i >= s.length) return null
                when (s[i]) {
                    ',' -> i++
                    '}' -> { i++; return out }
                    else -> return null
                }
            }
        }

        private fun arr(): List<Any?>? {
            i++ // [
            val out = mutableListOf<Any?>()
            skipWs()
            if (i < s.length && s[i] == ']') { i++; return out }
            while (true) {
                val v = value() ?: return null
                out += if (v === NULL) null else v
                skipWs()
                if (i >= s.length) return null
                when (s[i]) {
                    ',' -> i++
                    ']' -> { i++; return out }
                    else -> return null
                }
            }
        }

        private fun str(): String? {
            if (i >= s.length || s[i] != '"') return null
            i++
            val sb = StringBuilder()
            while (i < s.length) {
                val c = s[i++]
                when (c) {
                    '"' -> return sb.toString()
                    '\\' -> {
                        if (i >= s.length) return null
                        when (val e = s[i++]) {
                            '"' -> sb.append('"')
                            '\\' -> sb.append('\\')
                            '/' -> sb.append('/')
                            'b' -> sb.append('\b')
                            'f' -> sb.append('\u000C')
                            'n' -> sb.append('\n')
                            'r' -> sb.append('\r')
                            't' -> sb.append('\t')
                            'u' -> {
                                if (i + 4 > s.length) return null
                                val hex = s.substring(i, i + 4)
                                val code = hex.toIntOrNull(16) ?: return null
                                sb.append(code.toChar())
                                i += 4
                            }
                            else -> return null
                        }
                    }
                    else -> sb.append(c)
                }
            }
            return null
        }

        private fun number(): Number? {
            val start = i
            if (i < s.length && s[i] == '-') i++
            var sawDigit = false
            while (i < s.length && (s[i].isDigit() || s[i] in ".eE+-")) {
                if (s[i].isDigit()) sawDigit = true
                i++
            }
            if (!sawDigit) return null
            val raw = s.substring(start, i)
            return raw.toLongOrNull() ?: raw.toDoubleOrNull()
        }
    }

    private val NULL = Any()
}
