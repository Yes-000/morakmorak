package com.morakmorak.overlay

import java.time.DayOfWeek
import java.time.LocalDate
import java.time.LocalTime
import kotlin.math.roundToInt

/** 캐릭터 자세. 앉기(SIT)는 요즘의 나 3상태와 주민 옆 앉기에 쓴다. */
enum class Pose { WALK, IDLE, DOZE, SLEEP, SIT }

/**
 * "지금 패키지" 순수 도메인 (PLAN_ADDITIONS_2026-12-18).
 * 주민·시간대/계절·숨은 친밀감·재생 샘플처럼 Android에
 * 의존하지 않는 규칙만 둔다. 수치 표시·수집·죄책감 장치는 만들지 않는다.
 */
object NowPackage {

    // ---------- 상주 주민 ----------

    enum class SignatureAction { FLOP, SPIN, STRETCH, PEEP }

    data class Resident(
        val name: String,
        val variant: String,
        val emoji: String,
        val personality: String,
        val signature: SignatureAction,
        /** 짧은 반응만 한다. 사람인 척하는 긴 대화는 하지 않는다. */
        val replies: List<String>,
        val ballReactions: List<String>,
    )

    val residents: List<Resident> = listOf(
        Resident(
            name = "서연", variant = "tteok", emoji = "🍡",
            personality = "차분하게 옆자리를 지키는 주민",
            signature = SignatureAction.STRETCH,
            replies = listOf("응, 여기 있어", "천천히 해도 돼", "옆에 있을게", "물 한 잔 어때"),
            ballReactions = listOf("받았다!", "말랑해 ㅋㅋ", "헤헤 맞았어"),
        ),
        Resident(
            name = "지호", variant = "cloud", emoji = "☁️",
            personality = "졸리지만 빼꼼히 챙기는 주민",
            signature = SignatureAction.PEEP,
            replies = listOf("…응", "졸리지만 듣고 있어", "쉬엄쉬엄 하자", "구름처럼 흘러가자"),
            ballReactions = listOf("아야, 말랑해", "공이다 공", "…받았나?"),
        ),
        Resident(
            name = "민준", variant = "sprout", emoji = "🌱",
            personality = "신나서 한 바퀴 도는 주민",
            signature = SignatureAction.SPIN,
            replies = listOf("ㅋㅋㅋ 좋다", "나 여기 있어!", "신난다", "같이 쉬자"),
            ballReactions = listOf("받았다!!", "공 놀이 좋다", "헤헤"),
        ),
    )

    fun resident(name: String): Resident? = residents.firstOrNull { it.name == name }

    // ---------- 시간대 · 요일 · 계절 ----------

    enum class TimeBand { DAWN, MORNING, LUNCH, AFTERNOON, EVENING, NIGHT }

    fun timeBand(hour: Int): TimeBand = when (hour) {
        in 5..7 -> TimeBand.DAWN
        in 8..11 -> TimeBand.MORNING
        in 12..13 -> TimeBand.LUNCH
        in 14..17 -> TimeBand.AFTERNOON
        in 18..22 -> TimeBand.EVENING
        else -> TimeBand.NIGHT
    }

    /** 주민 일과 한 줄. 활동 표시는 hover/탭에서만 보이고 상시 표시가 아니다. */
    fun routineActivity(resident: Resident, band: TimeBand): String = when (band) {
        TimeBand.DAWN -> when (resident.name) {
            "서연" -> "기지개 켜는 중"
            "지호" -> "아직 조는 중"
            else -> "새싹 물 주는 중"
        }
        TimeBand.MORNING -> when (resident.name) {
            "서연" -> "옆자리 지키는 중"
            "지호" -> "빼꼼 구경 중"
            else -> "신나게 돌아다니는 중"
        }
        TimeBand.LUNCH -> when (resident.name) {
            "서연" -> "점심 쉬는 중"
            "지호" -> "점심 졸기 중"
            else -> "간식 구경 중"
        }
        TimeBand.AFTERNOON -> when (resident.name) {
            "서연" -> "차분히 앉아 있는 중"
            "지호" -> "구름 세는 중"
            else -> "한 바퀴 도는 중"
        }
        TimeBand.EVENING -> when (resident.name) {
            "서연" -> "저녁 바람 쐬는 중"
            "지호" -> "노을 구경 중"
            else -> "오늘 하루 정리 중"
        }
        TimeBand.NIGHT -> when (resident.name) {
            "서연" -> "조용히 쉬는 중"
            "지호" -> "자는 중"
            else -> "졸린 중"
        }
    }

    /** 시간대별 기본 자세 힌트. 강제하지 않고 자세 전환 때 가중치로만 쓴다. */
    fun routinePose(band: TimeBand, resident: Resident): Pose = when (band) {
        TimeBand.DAWN -> if (resident.name == "지호") Pose.DOZE else Pose.IDLE
        TimeBand.MORNING -> Pose.WALK
        TimeBand.LUNCH -> if (resident.name == "민준") Pose.IDLE else Pose.DOZE
        TimeBand.AFTERNOON -> Pose.WALK
        TimeBand.EVENING -> Pose.IDLE
        TimeBand.NIGHT -> if (resident.name == "서연") Pose.DOZE else Pose.SLEEP
    }

    enum class Season { SPRING, SUMMER, AUTUMN, WINTER }

    fun season(month: Int): Season = when (month) {
        3, 4, 5 -> Season.SPRING
        6, 7, 8 -> Season.SUMMER
        9, 10, 11 -> Season.AUTUMN
        else -> Season.WINTER
    }

    /** 계절 색감(ARGB). 수집·교체 선택 없이 날짜로 자동 적용되는 옅은 색조다. */
    fun seasonTintArgb(month: Int): Int = when (season(month)) {
        Season.SPRING -> 0xFFF6C9D4.toInt()
        Season.SUMMER -> 0xFFBFE3C0.toInt()
        Season.AUTUMN -> 0xFFF2D3A0.toInt()
        Season.WINTER -> 0xFFC7D8F2.toInt()
    }

    fun seasonLine(month: Int): String = when (season(month)) {
        Season.SPRING -> "봄바람이 살랑해"
        Season.SUMMER -> "여름빛이 쨍해"
        Season.AUTUMN -> "가을 공기가 맑아"
        Season.WINTER -> "겨울 공기가 차가워"
    }

    /**
     * 날짜 seed 한마디: 같은 날 같은 주민은 같은 말을 하고, 날이 바뀌면
     * 바뀐다. 모으는 도감·아카이브는 없다. 개수·흡연 언급은 넣지 않는다.
     */
    fun dailyLine(date: LocalDate, resident: Resident): String {
        val pool = mutableListOf(
            seasonLine(date.monthValue),
            when (date.dayOfWeek) {
                DayOfWeek.MONDAY -> "월요일은 천천히 시작하자"
                DayOfWeek.TUESDAY -> "화요일, 옆자리 지킬게"
                DayOfWeek.WEDNESDAY -> "수요일 반 왔어"
                DayOfWeek.THURSDAY -> "목요일, 조금만 더"
                DayOfWeek.FRIDAY -> "금요일 바람이 좋아"
                DayOfWeek.SATURDAY -> "토요일은 느긋하게"
                DayOfWeek.SUNDAY -> "일요일은 쉬엄쉬엄"
            },
            "오늘도 옆자리 지킬게",
            "물 마시는 중",
            "쉬는 중",
            "…",
        )
        pool += resident.replies
        val seed = date.toEpochDay() * 31L + resident.name.hashCode()
        val idx = ((seed % pool.size) + pool.size) % pool.size
        return pool[idx.toInt()]
    }

    fun dailyLineAt(date: LocalDate, time: LocalTime, resident: Resident): String {
        val band = timeBand(time.hour)
        return if (band == TimeBand.NIGHT) "조용히 쉬는 중" else dailyLine(date, resident)
    }

    // ---------- 숨은 친밀감 (수치 표시 없음, 부재 벌주기 없음) ----------

    /** 상호작용 횟수 -> 단계. 단계도 화면에 숫자로 보여주지 않는다. */
    fun intimacyTier(interactions: Int): Int = when {
        interactions >= 30 -> 2
        interactions >= 10 -> 1
        else -> 0
    }

    /** 공을 되던질 확률. 친해질수록 먼저 주워 오는 쪽으로 기운다. */
    fun ballReturnChance(interactions: Int): Float =
        0.45f + intimacyTier(interactions) * 0.2f

    /** 옆에 앉으러 올 확률(주기 점검 1회당). */
    fun sitBesideChance(interactions: Int): Float =
        0.08f + intimacyTier(interactions) * 0.12f

    // ---------- 14일 재생 샘플 ----------

    /**
     * 기록이 부족할 때 재생 슬라이더에 쓰는 샘플 기록.
     * 반드시 "샘플 기록으로 본 작동 방식" 라벨과 함께 보여준다.
     * 효능 증거가 아니라 기준이 내려가는 장면 설명용이다.
     */
    fun sampleReplayRecords(today: LocalDate): QuitRecords {
        val counts = listOf(9, 9, 8, 8, 8, 7, 7, 6, 6, 5, 5, 5, 4, 4)
        val zone = java.time.ZoneId.systemDefault()
        return counts.mapIndexed { i, count ->
            val date = today.minusDays((counts.size - i).toLong())
            val times = (0 until count).map { k ->
                date.atTime(9 + k * 12 / maxOf(1, count), (k * 17) % 60)
                    .atZone(zone).toInstant().toEpochMilli()
            }
            QuitDomain.dayKey(date) to times.sorted()
        }.toMap()
    }

    /** 재생 한 장면: 그날 개수와 그날 시점 기준(중앙값) 변화. */
    data class ReplayFrame(
        val date: LocalDate,
        val count: Int?,
        val pace: Double?,
        val distanceWidths: Double,
    )

    fun replayFrame(
        records: QuitRecords, date: LocalDate, hour: Int,
        zone: java.time.ZoneId,
    ): ReplayFrame {
        val atMs = date.atTime(hour.coerceIn(0, 23), 0)
            .atZone(zone).toInstant().toEpochMilli()
        val pace = QuitDomain.pace(records, atMs, zone)
        val count = QuitDomain.countOn(records, date)
        return ReplayFrame(
            date = date,
            count = count,
            pace = pace,
            distanceWidths = if (pace == null) 0.0
            else QuitDomain.distanceWidths(pace, count ?: 0),
        )
    }

    fun replayPaceText(frame: ReplayFrame): String {
        val countText = frame.count?.let { "${it}개비" } ?: "미기록"
        val paceText = frame.pace?.let {
            "요즘 이쯤 ${it.roundToInt()}개비"
        } ?: "기준 쌓이는 중"
        return "${frame.date.monthValue}월 ${frame.date.dayOfMonth}일 · " +
            "그날 $countText · $paceText"
    }
}

