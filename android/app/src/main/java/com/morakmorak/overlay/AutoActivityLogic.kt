package com.morakmorak.overlay

/**
 * 현재 앱 자동 감지(활동 공유) 순수 규칙. 활동은 2단계다.
 *
 * - 상위: 설정 탭 토글을 켠 경우에만 UsageStatsManager로 포그라운드
 *   앱을 확인해 설치된 앱 라벨 그대로 "○○ 하는 중"으로 만든다.
 *   켜면 기본으로 보인다. 특정 앱 목록을 하드코딩하지 않으며,
 *   UnM 자신·런처·시스템 UI만 제외한다.
 * - 세부: 곡명·영상 제목 같은 구체적인 내용. 눈 토글(기본 켜짐)을
 *   뜬 경우에만 보이고 서버로 보낸다. 감겨 있으면 세부 문구 자체를
 *   만들지 않는다.
 * Android 의존성이 없어 단위 테스트로 검증한다.
 */
object AutoActivityLogic {
    /** 공유 중 포그라운드 앱 확인 간격. 상대 폴링(15초)보다 충분히 짧다. */
    const val POLL_INTERVAL_MS: Long = 3_000L

    /**
     * 제외 앱(런처·시스템 UI·UnM)으로 넘어간 뒤 이전 앱 문구를
     * 유지하는 시간. 알림창·최근 앱·권한 창 같은 잠깐의 전환으로
     * 문구가 깜빡이며 서버 동기화가 반복되는 것을 막는다.
     */
    const val EXCLUDED_GRACE_MS: Long = 12_000L

    /** 서비스 시작·공유 켤 때 거슬러 올라가 현재 앱을 찾는 범위. */
    const val INITIAL_LOOKBACK_MS: Long = 6L * 60 * 60 * 1000

    /** 평소 폴링에서 거슬러 올라가는 최대 범위(긴 공백 뒤 재탐색 기준). */
    const val MAX_POLL_LOOKBACK_MS: Long = 15L * 60 * 1000

    /** 서버 activity_text 상한(40자). */
    const val MAX_ACTIVITY_LENGTH: Int = 40

    // UsageEvents.Event 상수값 (순수 로직이라 Android 상수를 직접 쓰지 않는다).
    const val EVENT_RESUMED: Int = 1 // ACTIVITY_RESUMED / MOVE_TO_FOREGROUND
    const val EVENT_PAUSED: Int = 2 // ACTIVITY_PAUSED / MOVE_TO_BACKGROUND
    const val EVENT_SCREEN_NON_INTERACTIVE: Int = 16
    const val EVENT_KEYGUARD_SHOWN: Int = 17
    const val EVENT_ACTIVITY_STOPPED: Int = 23

    data class UsageEventLite(
        val packageName: String,
        val eventType: Int,
        val timeMs: Long,
    )

    /**
     * 이벤트 목록에서 지금 포그라운드인 앱 패키지를 고른다.
     *
     * 가장 최근에 재개(RESUMED)된 앱이 현재 앱이다. 홈으로 나가면
     * 런처가 재개되므로 그쪽이 잡히고, 호출 쪽이 제외 처리한다.
     * 마지막 재개 뒤에 화면 꺼짐·잠금 화면이 왔으면 현재 앱은 없다.
     * PAUSED는 같은 앱 안 화면 전환에서도 오므로 현재 앱 판정에 쓰지
     * 않는다(멀티윈도우에서 두 앱이 함께 재개된 경우도 마지막 재개 기준).
     * 구간 안에 재개 이벤트가 없으면 null(변화 없음으로 해석할 것).
     */
    fun latestForeground(events: List<UsageEventLite>): UsageEventLite? {
        var latest: UsageEventLite? = null
        var blockedAfterResume = false
        for (event in events.sortedBy { it.timeMs }) {
            when (event.eventType) {
                EVENT_RESUMED -> {
                    if (event.packageName.isNotBlank()) {
                        latest = event
                        blockedAfterResume = false
                    }
                }
                EVENT_SCREEN_NON_INTERACTIVE, EVENT_KEYGUARD_SHOWN -> {
                    if (latest != null && event.timeMs >= latest.timeMs) {
                        blockedAfterResume = true
                    }
                }
            }
        }
        return if (blockedAfterResume) null else latest
    }

    /**
     * 활동으로 보여주지 않는 패키지: UnM 자신(패키지명 com.morakmorak 유지), 홈 런처,
     * 시스템 UI·권한/설치 창처럼 "앱을 쓰는 중"이라 보기 어려운 것.
     * 그 밖의 앱은 시스템 앱이어도 라벨 그대로 보여준다.
     */
    private val SYSTEM_EXCLUDED: Set<String> = setOf(
        "android",
        "com.android.systemui",
        "com.android.permissioncontroller",
        "com.google.android.permissioncontroller",
        "com.android.packageinstaller",
        "com.google.android.packageinstaller",
        "com.android.keyguard",
    )

    /** 제외 앱일 때 보여줄 문구: 런처·시스템은 바탕화면, UnM은 앱 이름. */
    fun excludedActivityText(packageName: String, ownPackage: String): String =
        if (packageName == ownPackage) "UnM 하는 중" else "바탕화면"

    fun isExcluded(
        packageName: String,
        ownPackage: String,
        launcherPackages: Set<String>,
    ): Boolean =
        packageName.isBlank() ||
            packageName == ownPackage ||
            packageName in launcherPackages ||
            packageName in SYSTEM_EXCLUDED

    /**
     * 앱 라벨 그대로 "○○ 하는 중". 라벨 안 줄바꿈·연속 공백만 정리하고
     * 서버 상한(40자)에 걸릴 때만 라벨 쪽을 줄인다.
     */
    fun activityTextForLabel(label: String): String? {
        val clean = label.trim().replace(Regex("\\s+"), " ")
        if (clean.isBlank()) return null
        val suffix = " 하는 중"
        val maxLabel = MAX_ACTIVITY_LENGTH - suffix.length
        val shown = if (clean.length > maxLabel) {
            clean.take(maxLabel).trimEnd()
        } else {
            clean
        }
        if (shown.isBlank()) return null
        return shown + suffix
    }

    /** 제외 앱으로 넘어간 뒤 유예가 지났는지. excludedSinceMs=0이면 아님. */
    fun excludedGraceExpired(excludedSinceMs: Long, nowMs: Long): Boolean =
        excludedSinceMs > 0L && nowMs - excludedSinceMs >= EXCLUDED_GRACE_MS

    /**
     * 서버에 보낼 활동 문구 결정.
     * 자동 감지가 기본이고, 직접 적은 문구는 자동 감지가 없을 때
     * (권한 없음·런처·화면 꺼짐 등)만 대신 쓴다. 상태 메시지는
     * 활동 문구로 재사용하지 않는다.
     */
    fun outgoingActivity(
        share: Boolean,
        autoText: String?,
        manualText: String,
    ): String? {
        if (!share) return null
        val auto = autoText?.trim()?.takeIf { it.isNotBlank() }
        val manual = manualText.trim().takeIf { it.isNotBlank() }
        return (auto ?: manual)?.take(MAX_ACTIVITY_LENGTH)
    }

    /**
     * 서버에 보낼 세부 문구. 상위 공유와 눈 토글이 모두 켜지고 음악
     * 공유까지 켠 경우에만 곡명을 세부로 만든다. 하나라도 꺼져 있으면
     * null이라 세부 문구가 기기 밖으로 나가지 않는다.
     */
    fun outgoingDetail(
        share: Boolean,
        detailShare: Boolean,
        shareMusic: Boolean,
        musicText: String,
    ): String? {
        if (!share || !detailShare || !shareMusic) return null
        val music = musicText.trim().replace(Regex("\\s+"), " ")
            .takeIf { it.isNotBlank() } ?: return null
        return "♪ $music".take(MAX_ACTIVITY_LENGTH).trimEnd()
            .takeIf { it != "♪" }
    }

    /**
     * 상대 화면·내 미리보기 한 줄. 세부 허용이 없으면 상위만,
     * 상위가 없으면 세부만 보여준다.
     */
    fun composeActivity(activity: String?, detail: String?): String? {
        val upper = activity?.trim()?.takeIf { it.isNotBlank() }
        val lower = detail?.trim()?.takeIf { it.isNotBlank() }
        return when {
            upper != null && lower != null -> "$upper · $lower"
            else -> upper ?: lower
        }
    }

    /**
     * 그룹 멤버 활동 표시 문구. 상위는 공유를 켠 경우에만, 세부는
     * 눈까지 뜬 경우에만 붙인다(서버가 실어 보내도 허용 없으면 버림).
     */
    fun memberActivityText(
        share: Boolean,
        activity: String?,
        detailShare: Boolean,
        detail: String?,
    ): String? {
        if (!share) return null
        return composeActivity(activity, if (detailShare) detail else null)
    }

    /** 세부 링크로 쓸 수 있는 주소인지. http/https만 허용한다. */
    fun validDetailUrl(raw: String?): String? {
        val value = raw?.trim()?.takeIf { it.isNotBlank() } ?: return null
        if (value.length > 500 || value.any { it.isWhitespace() || it == '<' || it == '>' }) {
            return null
        }
        val lower = value.lowercase()
        if (!lower.startsWith("https://") && !lower.startsWith("http://")) return null
        val host = value.substringAfter("://").substringBefore("/")
            .substringBefore("?").substringBefore("#")
        if (host.isBlank() || '@' in host || '.' !in host) return null
        return value
    }

    /**
     * 세부 이름을 눌렀을 때 열 링크. 실제 링크가 있으면 그걸, 없으면
     * 이름 검색 링크 폴백. 세부가 없으면 링크도 없다(숨김 연동).
     */
    fun detailLinkFor(detail: String?, url: String?): String? {
        val name = detail?.trim()
            ?.removePrefix("♪")?.removePrefix("▶")?.trim()
            ?.takeIf { it.isNotBlank() } ?: return null
        return validDetailUrl(url)
            ?: "https://www.youtube.com/results?search_query=" +
                java.net.URLEncoder.encode(name, "UTF-8")
    }

    /** 멤버 세부 링크. 눈이 감겨 있으면 링크도 돌려주지 않는다. */
    fun memberActivityLink(
        share: Boolean,
        detailShare: Boolean,
        detail: String?,
        detailUrl: String?,
    ): String? {
        if (!share || !detailShare) return null
        return detailLinkFor(detail, detailUrl)
    }

    /**
     * 미디어 세션 메타데이터를 세부 문구로 만든다. 유튜브 계열은 ▶,
     * 그 외 음악 앱은 ♪를 붙이고 아티스트가 있으면 함께 적는다.
     */
    fun mediaDetailText(
        title: String?,
        artist: String?,
        packageName: String,
    ): String? {
        val cleanTitle = title?.trim()?.replace(Regex("\\s+"), " ")
            ?.takeIf { it.isNotBlank() } ?: return null
        val cleanArtist = artist?.trim()?.replace(Regex("\\s+"), " ")
            ?.takeIf { it.isNotBlank() && it != cleanTitle }
        val prefix = if ("youtube" in packageName.lowercase()) "▶" else "♪"
        val body = if (cleanArtist != null && prefix == "♪") {
            "$cleanTitle — $cleanArtist"
        } else {
            cleanTitle
        }
        return "$prefix $body".take(MAX_ACTIVITY_LENGTH).trimEnd()
            .takeIf { it.length > 2 }
    }
}
