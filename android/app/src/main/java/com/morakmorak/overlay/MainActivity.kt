package com.morakmorak.overlay

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.content.res.ColorStateList
import android.os.Build
import android.os.PowerManager
import android.os.Bundle
import android.provider.Settings
import android.text.Layout
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import java.time.Instant
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.ZoneId

class MainActivity : Activity() {
    private lateinit var statusText: TextView
    private var destroyed = false
    private val stageViews = mutableListOf<CharacterView>()
    private var inAppStageNote: TextView? = null
    // 계정·그룹 영역 (로그인 상태가 바뀌면 다시 그린다)
    private var accountStatusText: TextView? = null
    private var groupStatusText: TextView? = null
    private var groupListBox: LinearLayout? = null
    private var currentGroups: List<MorakGroup> = emptyList()
    // 그룹 만들기 중복 클릭 차단 + 멱등키. 같은 이름으로 재시도하면
    // 같은 clientRequestId를 보내 서버가 중복 그룹을 만들지 않게 한다.
    private var createGroupInFlight = false
    private var pendingCreateName: String? = null
    private var pendingCreateRequestId: String? = null
    private var joinGroupInFlight = false
    // 낙관적 업데이트 중인 그룹 id. 같은 그룹에 중복 요청이 겹치지 않게
    // 토글·메뉴를 잠근다. 임시(생성 중) 그룹 id도 여기 들어간다.
    private val pendingGroupIds = mutableSetOf<String>()
    // 하단 탭바 (홈/그룹/캐릭터/기록/프로필). 오버레이 패널과 같은 순서다.
    // 들어오면 그룹 탭을 연다.
    private var currentTab = TAB_HOME
    private val tabScrolls = mutableListOf<ScrollView>()
    private val tabItems = mutableListOf<LinearLayout>()
    private val tabIcons = mutableListOf<LineIconView>()
    private val tabLabels = mutableListOf<TextView>()
    /** 앱 화면을 본 시각. 상태 표시 판정에만 쓰고 저장하지 않는다. */
    private var activitySeenAt = 0L
    // 홈 요약 카드 (프로필·그룹 멤버·오늘 기록)
    private var homeMyChar: CharacterView? = null
    private var homeMyNameText: TextView? = null
    private var homeMySubText: TextView? = null
    private var homeGroupText: TextView? = null
    private var homeTodayText: TextView? = null
    private var homeTodayCard: View? = null
    // 기록 탭 감연 캠페인 토글 (기본 OFF, 켰을 때만 아래 구분이 보인다)
    private var campaignSwitch: Switch? = null
    private var campaignSubBox: LinearLayout? = null
    private val campaignFlavorButtons = mutableListOf<Pair<QuitMode, Button>>()
    private var permissionPreviewCard: View? = null
    // 프로필 탭 헤더·상태·계정 폼
    private var profileChar: CharacterView? = null
    private var profileNameText: TextView? = null
    private var profileSubText: TextView? = null
    private var profileTodayText: TextView? = null
    private val presenceButtons = mutableListOf<Pair<String, Button>>()
    private var accountFormBox: LinearLayout? = null
    private var logoutBtn: Button? = null
    // 활동 공유 토글·안내·사용정보 접근 버튼 (권한 상태 따라 다시 그림)
    private var activityShareSwitch: Switch? = null
    private var activityDetailSwitch: Switch? = null
    private var activityShareNote: TextView? = null
    private var usageAccessBtn: Button? = null
    // 기록 탭
    private var recordCountText: TextView? = null
    private var recordSubText: TextView? = null
    private var recordRecentText: TextView? = null
    private var recordPlusBtn: Button? = null
    private var recordMinusBtn: Button? = null
    private var recordModeText: TextView? = null
    private var recordCoverSwitch: Switch? = null
    // 기록 탭: 캠페인 OFF면 대화 기록, ON이면 감연 기록만 보인다.
    private var recordQuitSection: LinearLayout? = null
    private var recordChatSection: LinearLayout? = null
    private var recordChatText: TextView? = null
    private var lastPlusAtMain = 0L
    private var lastMinusAtMain = 0L
    // 프로필 탭 자체 캐릭터(도트 에디터·공유) 영역
    private val variantButtonsMain = mutableListOf<Pair<String, Button>>()
    // 캐릭터 탭: 오버레이 패널 캐릭터 탭과 같은 항목·순서로 둔다.
    private var charPreview: CharacterView? = null
    private var charPreviewInfo: TextView? = null
    private var sizePreviewChar: CharacterView? = null
    private var charShowSwitch: Switch? = null
    private val edgeButtonsMain = mutableListOf<Pair<Edge, Button>>()
    private val colorButtonsMain = mutableListOf<Pair<Int, Button>>()
    private val residentSwitchesMain = mutableListOf<Pair<String, Switch>>()
    private val emojiButtonsMain = mutableListOf<Pair<String, Button>>()
    private val awayButtonsMain = mutableListOf<Pair<Int, Button>>()
    private var customPreviewChar: CharacterView? = null
    private var customStatusText: TextView? = null
    private var customPresetBtn: Button? = null

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleAuthDeepLink(intent)
        if (intent.getBooleanExtra(EXTRA_OPEN_GROUP, false)) {
            selectTab(TAB_GROUP)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putInt(STATE_TAB, currentTab)
    }

    /** 하단 탭 전환. 탭 화면은 한 번 만들어 두고 보이기/숨기기만 바꾼다. */
    private fun selectTab(index: Int, refreshGroup: Boolean = true) {
        currentTab = index
        tabScrolls.forEachIndexed { i, scroll ->
            scroll.visibility = if (i == index) View.VISIBLE else View.GONE
        }
        paintTabBar()
        when (index) {
            TAB_HOME -> paintHomeSummary()
            TAB_GROUP -> if (refreshGroup) refreshGroups()
            TAB_CHARACTER -> paintCharacterTab()
            TAB_RECORD -> paintRecord()
            TAB_PROFILE -> paintProfileHeader()
        }
    }

    private fun paintTabBar() {
        tabItems.forEachIndexed { i, item ->
            val selected = i == currentTab
            // 선택 탭은 진한 라벤더+흰 선 아이콘+그림자, 비선택은
            // 크림+테두리로 가른다(투명도로 흐리지 않는다).
            item.background = with(UiTheme) {
                if (selected) {
                    roundBg(UiTheme.SELECTED, UiTheme.SELECTED_BORDER, 14)
                } else {
                    roundBg(UiTheme.UNSELECTED, UiTheme.UNSELECTED_BORDER, 14)
                }
            }
            item.elevation = dp(if (selected) 3 else 1).toFloat()
            val color = if (selected) UiTheme.ON_SELECTED else UiTheme.MUTED
            tabIcons.getOrNull(i)?.apply {
                // 활성 탭만 선 색으로 구분한다(채움 아이콘 없음).
                iconColor = color
                alpha = 1f
            }
            tabLabels.getOrNull(i)?.apply {
                setTextColor(color)
                setTypeface(
                    typeface,
                    if (selected) android.graphics.Typeface.BOLD
                    else android.graphics.Typeface.NORMAL,
                )
            }
        }
    }

    /**
     * 닉네임·활동 공유를 서버에 동기화한다(로그인 중일 때만).
     * 활동 문구는 오버레이가 자동 감지한 값이 기준이라, 오버레이가
     * 떠 있으면 그쪽에 맡기고 여기서는 덮지 않는다. 오버레이가 없을
     * 때만 공유 여부와 수동 문구를 직접 보낸다.
     * 실패하면 dirty를 남겨 다음 폴링/새로고침에서 다시 보낸다.
     */
    private fun syncProfileAndActivity(
        notifyFailure: Boolean = false,
        forceActivity: Boolean = false,
    ) {
        if (Auth.loadUser(this) == null) return
        val name = Prefs.myName(this)
        if (Prefs.profileSyncDirty(this)) {
            Thread {
                val ok = runCatching { Auth.updateMyProfile(this, name) }
                    .onSuccess { Prefs.setProfileSyncDirty(this, false) }
                    .isSuccess
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    if (ok) {
                        paintAccountStatus()
                        refreshGroups()
                    } else if (notifyFailure) {
                        toast("서버 동기화에 실패했어요. 연결되면 다시 보낼게요")
                    }
                }
            }.start()
        }
        if (OverlayService.isRunning) {
            // 오버레이가 현재 앱을 다시 확인해 원하는 값을 맞춘다.
            if (forceActivity || Prefs.activitySyncDirty(this)) refreshOverlay()
        } else if (forceActivity || Prefs.activitySyncDirty(this)) {
            val share = Prefs.shareActivity(this)
            ActivitySyncer.request(
                context = this,
                share = share,
                activity = ActivityLogic.outgoingActivity(
                    share, autoText = null, manualText = Prefs.activityText(this),
                ),
                detailShare = Prefs.shareActivityDetail(this),
                detail = if (share && Prefs.shareActivityDetail(this)) {
                    MediaDetail.current(this)?.detailText
                        ?: AutoActivityLogic.outgoingDetail(
                            share = share,
                            detailShare = true,
                            shareMusic = Prefs.shareMusic(this),
                            musicText = Prefs.musicText(this),
                        )
                } else null,
                detailUrl = if (share && Prefs.shareActivityDetail(this)) {
                    MediaDetail.current(this)?.detailUrl
                        ?: AutoActivityLogic.validDetailUrl(Prefs.musicUrl(this))
                } else null,
                force = forceActivity,
                onFailure = if (notifyFailure) {
                    {
                        runOnUiThread {
                            if (!destroyed) {
                                toast("서버 동기화에 실패했어요. 연결되면 다시 보낼게요")
                            }
                        }
                    }
                } else {
                    null
                },
            )
        }
    }

    /**
     * 세부 보이기 눈 토글 변경: 기본 켜짐. 상위 활동은 그대로 두고
     * 세부만 보이고/숨긴다. 상위가 꺼져 있으면 선호만 저장한다.
     */
    private fun onActivityDetailToggled(detailShare: Boolean) {
        Prefs.setShareActivityDetail(this, detailShare)
        if (Prefs.shareActivity(this)) {
            Prefs.setActivitySyncDirty(this, true)
            syncProfileAndActivity(notifyFailure = true, forceActivity = true)
        }
        refreshOverlay()
        paintActivityShare()
    }

    /** 상위 활동 공유 토글 변경: 저장하고 서버·오버레이에 바로 반영한다. */
    private fun onActivityShareToggled(share: Boolean) {
        Prefs.setShareActivity(this, share)
        Prefs.setActivitySyncDirty(this, true)
        if (share && !UsageAccess.hasAccess(this)) {
            toast("사용정보 접근을 켜야 지금 쓰는 앱이 자동으로 보여요")
        }
        syncProfileAndActivity(notifyFailure = true, forceActivity = true)
        refreshOverlay()
        paintActivityShare()
    }

    /** 활동 공유 토글·안내·사용정보 접근 버튼을 현재 상태로 다시 그린다. */
    private fun paintActivityShare() {
        val share = Prefs.shareActivity(this)
        activityShareSwitch?.let { switch ->
            if (switch.isChecked != share) {
                switch.setOnCheckedChangeListener(null)
                switch.isChecked = share
                switch.setOnCheckedChangeListener { _, v ->
                    onActivityShareToggled(v)
                }
            }
        }
        val detailShare = Prefs.shareActivityDetail(this)
        activityDetailSwitch?.let { switch ->
            if (switch.isChecked != detailShare) {
                switch.setOnCheckedChangeListener(null)
                switch.isChecked = detailShare
                switch.setOnCheckedChangeListener { _, v ->
                    onActivityDetailToggled(v)
                }
            }
        }
        val granted = UsageAccess.hasAccess(this)
        usageAccessBtn?.visibility = if (granted) View.GONE else View.VISIBLE
        activityShareNote?.text = when {
            !share ->
                "켜면 지금 쓰는 앱이 \"카카오톡 하는 중\"처럼 자동으로 떠요. " +
                    "그룹 멤버가 내 캐릭터를 눌렀을 때만 보여요. " +
                    "곡명 같은 세부는 아래 눈 토글을 뜬 경우에만 보여요." +
                    if (granted) "" else " 자동 감지에는 사용정보 접근이 필요해요."
            !granted ->
                "사용정보 접근이 꺼져 있어 지금 쓰는 앱을 알 수 없어요. " +
                    "켜면 모든 앱이 이름 그대로 자동으로 보여요."
            else ->
                "지금 쓰는 앱이 자동으로 보여요. " +
                    "그룹 멤버가 내 캐릭터를 눌렀을 때만 떠요." +
                    if (detailShare) " 세부까지 보이는 중이에요."
                    else " 세부는 눈을 감아 숨기는 중이에요."
        }
    }

    /** 로그인 직후 서버 닉네임을 로컬 이름표에 맞춘다(못 보낸 변경은 유지). */
    private fun adoptServerNickname(user: Auth.User) {
        if (Prefs.profileSyncDirty(this)) return
        NicknameLogic.validate(user.name).name?.let { serverName ->
            Prefs.setMyName(this, serverName)
            stageViews.firstOrNull()?.apply {
                displayName = serverName; invalidate()
            }
            paintHomeSummary()
            paintProfileHeader()
        }
    }

    private fun handleAuthDeepLink(intent: Intent?) {
        val loginError = intent?.data?.getQueryParameter("login_error")
        if (loginError != null) {
            toast(if (loginError == "access_denied") "로그인을 취소했어요"
                  else "소셜 로그인에 실패했어요. 잠시 뒤 다시 해주세요")
            return
        }
        val code = intent?.data?.getQueryParameter("code") ?: return
        Thread {
            try {
                val user = Auth.exchange(this, code)
                adoptServerNickname(user)
                adoptServerCharacter(user)
                syncProfileAndActivity()
                runOnUiThread {
                    if (!destroyed) {
                        toast("${user.name} 님, 로그인했어요")
                        paintAccountStatus()
                        paintVariantButtonsMain()
                        paintCustomSection()
                        refreshGroups()
                        refreshOverlay()
                    }
                }
            } catch (e: Exception) {
                runOnUiThread { if (!destroyed) toast("로그인에 실패했어요. 다시 해주세요") }
            }
        }.start()
    }

    override fun onDestroy() {
        destroyed = true
        super.onDestroy()
    }

    /** 고급/부가 섹션 접기: 제목을 누르면 펼친다(기본 접힘). */
    private fun collapsible(
        root: LinearLayout,
        title: String,
        build: (LinearLayout) -> Unit,
    ) {
        val section = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = android.view.View.GONE
        }
        build(section)
        var open = false
        fun chevron(open: Boolean) = LineIconDrawable(
            if (open) LineIcon.CHEVRON_DOWN else LineIcon.CHEVRON_RIGHT,
            0xFF6D5A7E.toInt(), dp(18),
        )
        val header = TextView(this).apply {
            text = title
            setCompoundDrawablesWithIntrinsicBounds(chevron(false), null, null, null)
            compoundDrawablePadding = dp(6)
            textSize = 15f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(0xFF6D5A7E.toInt())
            gravity = Gravity.START or Gravity.CENTER_VERTICAL
            minHeight = dp(40)
            setPadding(dp(4), dp(6), dp(4), dp(6))
            isClickable = true
            isFocusable = true
            setOnClickListener {
                open = !open
                section.visibility =
                    if (open) android.view.View.VISIBLE else android.view.View.GONE
                setCompoundDrawablesWithIntrinsicBounds(chevron(open), null, null, null)
            }
        }
        root.addView(header)
        root.addView(section)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        handleAuthDeepLink(intent)
        activitySeenAt = System.currentTimeMillis()
        currentTab = when {
            intent?.getBooleanExtra(EXTRA_OPEN_GROUP, false) == true -> TAB_GROUP
            savedInstanceState != null ->
                savedInstanceState.getInt(STATE_TAB, TAB_HOME).coerceIn(TAB_HOME, TAB_PROFILE)
            else -> TAB_HOME
        }
        // 탭별 페이지. 아래 기존 섹션들은 root가 가리키는 페이지에 붙는다:
        // 홈(소개·업데이트·무대) -> 프로필(계정·닉네임·캐릭터) 순서로
        // root를 바꿔 가며 쌓고, 그룹·기록은 전용 빌더가 채운다.
        fun pageLayout() = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            // 하단 여백은 탭바 위에 뜨는 오버레이 캐릭터 띠만큼 비워,
            // 마지막 내용이 캐릭터에 가리지 않게 끝까지 스크롤되게 한다.
            setPadding(dp(16), dp(18), dp(16), dp(104))
            setBackgroundColor(UiTheme.BG)
        }
        val homePage = pageLayout()
        val groupPage = pageLayout()
        val characterPage = pageLayout()
        val recordPage = pageLayout()
        val profilePage = pageLayout()
        var root = homePage
        root.addView(TextView(this).apply {
            text = "UnM"
            textSize = 20f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
        })
        // 첫 화면은 캐릭터 메신저가 주인공이다. 감연 캠페인은
        // 기록 탭 설정에서 켜는 선택 기능이라 여기서 내세우지 않는다.
        root.addView(TextView(this).apply {
            text = "혼자가 아니라, 옆자리에서 함께"
            textSize = 24f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setPadding(0, dp(14), 0, dp(6))
        })
        root.addView(TextView(this).apply {
            text = "친구 캐릭터가 화면 가장자리에 떠서 채팅하고 응원해요.\n" +
                "내 캐릭터를 누르면 바로 한마디를 보낼 수 있어요."
            textSize = 14f
            setTextColor(0xFF6F675E.toInt())
            setPadding(0, 0, 0, dp(14))
        })
        statusText = TextView(this).apply {
            textSize = 13f
            setTextColor(0xFF6F675E.toInt())
        }
        root.addView(statusText)

        // 업데이트 카드: 첫 화면 상단에 항상 보인다. 실행 시 자동으로
        // version.json을 확인하고, 새 버전이면 안내 다이얼로그를 띄운다.
        // (옛 버전에서 버튼이 화면 중간에 숨겨져 있어 못 찾던 문제 수정)
        val updateCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(12), dp(14), dp(12))
            with(UiTheme) { asCard(UiTheme.CARD_LAVENDER, radiusDp = 18) }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(0, dp(8), 0, dp(12)) }
        }
        val updateText = TextView(this).apply {
            text = "현재 버전 ${Updater.currentVersionName(this@MainActivity)}"
            textSize = 14f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
        }
        updateCard.addView(updateText)
        val updateBtn = Button(this).apply { text = "업데이트 확인" }
        stylePrimary(updateBtn)
        updateCard.addView(updateBtn)
        root.addView(updateCard)
        var pendingUpdate: Updater.Info? = null
        fun startUpdate(info: Updater.Info) {
            updateBtn.isEnabled = false
            updateText.text = "새 버전 ${info.versionName} 다운로드 중 0%"
            Updater.downloadAndInstall(
                this@MainActivity, info,
                onProgress = { p ->
                    if (!destroyed) {
                        updateText.text = "새 버전 ${info.versionName} 다운로드 중 $p%"
                    }
                },
                onError = { msg ->
                    if (!destroyed) {
                        updateText.text = msg
                        updateBtn.isEnabled = true
                        updateBtn.text = "업데이트 다시 시도"
                    }
                },
                onReady = {
                    if (!destroyed) {
                        updateText.text = "설치 확인 창에서 \"설치\"를 눌러 주세요"
                        updateBtn.isEnabled = true
                    }
                },
            )
        }
        fun checkUpdate(auto: Boolean) {
            updateBtn.isEnabled = false
            if (!auto) updateText.text = "새 버전이 있는지 확인 중"
            Updater.check(this@MainActivity) { info ->
                if (destroyed) return@check
                updateBtn.isEnabled = true
                pendingUpdate = info
                if (info == null) {
                    updateText.text =
                        "현재 버전 ${Updater.currentVersionName(this@MainActivity)} · 최신이에요"
                    updateBtn.text = "업데이트 확인"
                    if (!auto) toast("이미 최신 버전이에요")
                } else {
                    updateText.text = "새 버전 ${info.versionName}이 있어요" +
                        if (info.notes.isNotBlank()) "\n${info.notes}" else ""
                    updateBtn.text = "지금 업데이트"
                    if (auto) {
                        android.app.AlertDialog.Builder(this@MainActivity)
                            .setTitle("새 버전 ${info.versionName}이 있어요")
                            .setMessage(
                                info.notes.ifBlank { "업데이트하면 새 기능을 바로 쓸 수 있어요." },
                            )
                            .setPositiveButton("지금 업데이트") { _, _ -> startUpdate(info) }
                            .setNegativeButton("나중에", null)
                            .show().also { wrapDialogTitle(it) }
                    }
                }
            }
        }
        updateBtn.setOnClickListener {
            val info = pendingUpdate
            if (info != null) startUpdate(info) else checkUpdate(auto = false)
        }
        checkUpdate(auto = true)

        // 홈 요약: 내 프로필 · 그룹 멤버 현황 (오늘 기록은 캠페인 ON일 때만).
        buildHomeCards(root)

        // 오버레이 권한 동선: 요청 전에 "화면 가장자리에 상주해요" 미리보기.
        // 거부해도 아래 앱 안 모드에서 캐릭터를 볼 수 있다.
        // 이미 허용된 기기에서는 홈을 짧게 유지하려고 숨긴다(onResume에서 판정).
        val permissionPreview = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(12), dp(14), dp(12))
            with(UiTheme) { asCard(UiTheme.CARD_CREAM, radiusDp = 18) }
        }
        permissionPreview.addView(TextView(this).apply {
            text = "화면 가장자리에 상주해요"
            textSize = 16f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
        })
        permissionPreview.addView(TextView(this).apply {
            text = "허용하면 캐릭터가 다른 앱 위 가장자리에 떠요."
            textSize = 13f
            setPadding(0, dp(4), 0, dp(8))
        })
        val edgeRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.BOTTOM
            setPadding(dp(8), dp(24), dp(8), dp(4))
            with(UiTheme) { asCard(UiTheme.CARD, radiusDp = 14, elevationDp = 1f) }
        }
        listOf(
            Prefs.myVariant(this) to Prefs.myBodyColor(this),
            "tteok" to 0, "cloud" to 0, "sprout" to 0,
        ).forEachIndexed { index, (variant, color) ->
            val mini = CharacterView(this).apply {
                bare = true; pixel = 3; pose = Pose.WALK
                this.variant = variant
                bodyColor = color
                if (index == 0) {
                    customArt = Prefs.appliedCustom(this@MainActivity)?.art
                }
                seasonTint = NowPackage.seasonTintArgb(LocalDate.now().monthValue)
            }
            edgeRow.addView(
                mini,
                LinearLayout.LayoutParams(0, mini.spriteHeight(), 1f),
            )
        }
        permissionPreview.addView(edgeRow)
        permissionPreviewCard = permissionPreview
        root.addView(permissionPreview)

        // 앱 안 모드(폴백): 권한이 없어도 앱 안에서 캐릭터를 볼 수 있다.
        val stageLabel = TextView(this).apply {
            text = "앱 안 모드"
            textSize = 16f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setPadding(0, dp(18), 0, dp(4))
        }
        root.addView(stageLabel)
        val stageNote = TextView(this).apply {
            textSize = 13f
            setPadding(0, 0, 0, dp(8))
        }
        root.addView(stageNote)
        val stage = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.BOTTOM
            setPadding(dp(6), dp(10), dp(6), dp(6))
            with(UiTheme) { asCard(UiTheme.CARD, radiusDp = 18, elevationDp = 1f) }
        }
        root.addView(stage)
        stageViews.clear()
        fun stageCharacter(
            name: String, variant: String, color: Int, pose: Pose,
            onTap: (CharacterView) -> Unit,
        ) {
            val view = CharacterView(this).apply {
                displayName = name
                this.variant = variant
                bodyColor = color
                this.pose = pose
                pixel = 3
                seasonTint = NowPackage.seasonTintArgb(LocalDate.now().monthValue)
            }
            stageViews.add(view)
            stage.addView(
                view,
                LinearLayout.LayoutParams(
                    0, view.contentHeight(), 1f,
                ),
            )
            // 탭 말풍선이 3~4줄로 늘어나면 칸 높이도 맞춰 윗줄 잘림을 막고,
            // 말풍선이 사라진 뒤에는 원래 높이로 되돌린다.
            view.setOnClickListener {
                onTap(view)
                fun fitStageHeight() {
                    (view.layoutParams as? LinearLayout.LayoutParams)?.let { lp ->
                        val want = view.contentHeight()
                        if (lp.height != want) {
                            lp.height = want
                            view.requestLayout()
                        }
                    }
                }
                fitStageHeight()
                view.postDelayed({ fitStageHeight() }, 3600)
            }
        }
        stageCharacter(
            Prefs.myName(this), Prefs.myVariant(this),
            Prefs.myBodyColor(this), Pose.IDLE,
        ) { view ->
            val records = Prefs.quitRecords(this)
            val now = System.currentTimeMillis()
            val text = if (Prefs.quitMode(this) == QuitMode.MESSENGER) {
                "여기 있어요"
            } else {
                QuitDomain.paceRangeText(records, now, ZoneId.systemDefault())
                    ?: "기록이 쌓이면 요즘의 나가 같이 걸어요"
            }
            view.bubble = text
            view.invalidate()
            view.postDelayed({
                if (view.bubble == text) {
                    view.bubble = null
                    view.invalidate()
                }
            }, 3500)
        }
        NowPackage.residents.forEach { resident ->
            stageCharacter(
                resident.name, resident.variant, 0,
                NowPackage.routinePose(
                    NowPackage.timeBand(java.time.LocalTime.now().hour), resident,
                ),
            ) { view ->
                val line = NowPackage.dailyLineAt(
                    LocalDate.now(), java.time.LocalTime.now(), resident,
                )
                view.bubble = line
                view.playAction(
                    when (resident.signature) {
                        NowPackage.SignatureAction.FLOP -> BodyAction.FLOP
                        NowPackage.SignatureAction.SPIN -> BodyAction.SPIN
                        NowPackage.SignatureAction.STRETCH -> BodyAction.STRETCH
                        NowPackage.SignatureAction.PEEP -> BodyAction.PEEP
                    },
                    1100,
                )
                view.invalidate()
                view.postDelayed({
                    if (view.bubble == line) {
                        view.bubble = null
                        view.invalidate()
                    }
                }, 3500)
            }
        }
        Prefs.guestStay(this)?.takeIf {
            NowPackage.guestActive(it.arrivedAtMs, System.currentTimeMillis())
        }?.let { stay ->
            stageCharacter(stay.card.name, stay.card.variant, stay.card.colorArgb, Pose.IDLE) { view ->
                val line = stay.card.line.ifBlank { "손님으로 왔어요" }
                view.bubble = line
                view.invalidate()
                view.postDelayed({
                    if (view.bubble == line) {
                        view.bubble = null
                        view.invalidate()
                    }
                }, 3500)
            }
        }
        inAppStageNote = stageNote

        val launchBtn = Button(this).apply {
            text = "캐릭터 띄우기"
            textSize = 17f
            setOnClickListener { startOverlay() }
        }
        stylePrimary(launchBtn)
        launchBtn.minHeight = dp(42)
        launchBtn.minimumHeight = dp(42)
        root.addView(launchBtn)
        val overlaySubRow = ChipFlowLayout(this)
        val permissionBtn = Button(this).apply {
            text = "\"다른 앱 위에 표시\" 권한"
            setOnClickListener { requestOverlayPermission() }
        }
        styleSoft(permissionBtn)
        val stopBtn = Button(this).apply {
            text = "캐릭터 내리기"
            setOnClickListener {
                stopService(Intent(this@MainActivity, OverlayService::class.java))
                toast("캐릭터를 내렸어요")
            }
        }
        styleSoft(stopBtn)
        overlaySubRow.addView(permissionBtn)
        overlaySubRow.addView(stopBtn)
        root.addView(overlaySubRow)

        // 프로필 탭: 헤더(캐릭터·닉네임·상태·오늘 기록·설정 진입)부터 쌓는다.
        root = profilePage
        buildProfileHeader(root)

        // 계정: 로그인 없이도 쓸 수 있고, 실제 친구 동기화만 로그인이 필요하다.
        root.addView(TextView(this).apply {
            text = "계정"
            textSize = 17f
            setPadding(0, dp(24), 0, dp(4))
        })
        val accountStatus = TextView(this).apply { textSize = 14f }
        accountStatusText = accountStatus
        root.addView(accountStatus)
        val accountForm = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        accountFormBox = accountForm
        root.addView(accountForm)
        paintAccountStatus()
        val emailEdit = EditText(this).apply { hint = "이메일"; setSingleLine(true) }
        val passwordEdit = EditText(this).apply {
            hint = "비밀번호 (8자 이상)"
            setSingleLine(true)
            inputType = android.text.InputType.TYPE_CLASS_TEXT or
                android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        val nickEdit = EditText(this).apply {
            hint = "닉네임 (가입할 때만, 1~20자)"
            setSingleLine(true)
        }
        accountForm.addView(emailEdit); accountForm.addView(passwordEdit)
        accountForm.addView(nickEdit)
        fun authAsync(action: () -> Auth.User, done: String) {
            Thread {
                try {
                    val user = action()
                    adoptServerNickname(user)
                    adoptServerCharacter(user)
                    syncProfileAndActivity()
                    runOnUiThread {
                        if (!destroyed) {
                            paintAccountStatus()
                            paintVariantButtonsMain()
                            paintCustomSection()
                            refreshGroups()
                            refreshOverlay()
                            val code = Auth.lastRecoveryCode
                            toast(
                                if (code != null) "복구 코드를 보관해 주세요: $code"
                                else "$done ${user.name} 님",
                            )
                            Auth.lastRecoveryCode = null
                        }
                    }
                } catch (e: Auth.ApiException) {
                    runOnUiThread { if (!destroyed) toast(Auth.errorMessage(e.code)) }
                } catch (e: Exception) {
                    runOnUiThread { if (!destroyed) toast("네트워크 문제가 생겼어요") }
                }
            }.start()
        }
        val loginBtn = Button(this).apply {
            text = "로그인"
            setOnClickListener {
                authAsync({ Auth.login(this@MainActivity, emailEdit.text.toString().trim(), passwordEdit.text.toString()) }, "로그인했어요.")
            }
        }
        stylePrimary(loginBtn)
        accountForm.addView(loginBtn)
        accountForm.addView(Button(this).apply {
            text = "회원가입"
            setOnClickListener {
                val checked = NicknameLogic.validate(nickEdit.text.toString())
                if (!checked.ok) {
                    toast(NicknameLogic.errorMessage(checked.error!!))
                    return@setOnClickListener
                }
                authAsync({
                    Auth.register(
                        this@MainActivity, emailEdit.text.toString().trim(),
                        passwordEdit.text.toString(), checked.name!!,
                    )
                }, "가입했어요.")
            }
        })
        // 소셜 로그인은 동그란 아이콘 버튼으로만 둔다(네모난 큰 버튼 금지).
        // 로그인 중이면 accountForm 전체가 숨겨져 어디에도 남지 않는다.
        accountForm.addView(mutedText("또는", 12f).apply {
            gravity = Gravity.CENTER
            setPadding(0, dp(14), 0, dp(8))
        })
        // 브랜드 원 배경은 그대로 두고, 안의 글리프만 선 아이콘/글자로 둔다.
        fun socialCircleBg(bg: Int) = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(bg)
            // 흰 원은 배경과 구분되게만 옅은 테두리를 둔다.
            if (bg == 0xFFFFFCF7.toInt()) setStroke(dp(1), UiTheme.UNSELECTED_BORDER)
        }
        fun View.asSocialButton(desc: String): View = apply {
            isClickable = true
            isFocusable = true
            isEnabled = false
            alpha = 0.35f
            contentDescription = desc
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
            layoutParams = LinearLayout.LayoutParams(dp(56), dp(56))
        }
        val kakaoBtn = LineIconView(
            this, LineIcon.CHAT, 0xFF191919.toInt(),
        ).apply {
            background = socialCircleBg(0xFFFEE500.toInt())
            setPadding(dp(15), dp(15), dp(15), dp(15))
        }.asSocialButton("카카오로 로그인")
        val googleBtn = TextView(this).apply {
            text = "G"
            textSize = 24f
            gravity = Gravity.CENTER
            setTextColor(0xFF4285F4.toInt())
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            background = socialCircleBg(0xFFFFFCF7.toInt())
        }.asSocialButton("구글로 로그인")
        val kakaoCaption = mutedText("카카오 · 준비 중", 12f).apply {
            gravity = Gravity.CENTER
            setPadding(0, dp(6), 0, 0)
        }
        val googleCaption = mutedText("구글 · 준비 중", 12f).apply {
            gravity = Gravity.CENTER
            setPadding(0, dp(6), 0, 0)
        }
        fun socialColumn(circle: View, caption: TextView) =
            LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER_HORIZONTAL
                setPadding(dp(8), 0, dp(8), 0)
                addView(circle)
                addView(caption)
            }
        accountForm.addView(LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_HORIZONTAL
            addView(socialColumn(kakaoBtn, kakaoCaption))
            addView(socialColumn(googleBtn, googleCaption))
        })
        Thread {
            try {
                val (kakao, google) = Auth.providers(this)
                runOnUiThread {
                    if (!destroyed) {
                        kakaoBtn.isEnabled = kakao
                        kakaoBtn.alpha = if (kakao) 1f else 0.35f
                        kakaoCaption.text = if (kakao) "카카오" else "카카오 · 준비 중"
                        googleBtn.isEnabled = google
                        googleBtn.alpha = if (google) 1f else 0.35f
                        googleCaption.text = if (google) "구글" else "구글 · 준비 중"
                    }
                }
            } catch (e: Exception) { /* 오프라인이면 준비 중 유지 */ }
        }.start()
        kakaoBtn.setOnClickListener {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(Auth.socialStartUrl("kakao"))))
        }
        googleBtn.setOnClickListener {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(Auth.socialStartUrl("google"))))
        }
        val logoutButton = Button(this).apply {
            text = "로그아웃"
            setOnClickListener {
                Prefs.clearGroupCache(this@MainActivity)
                currentGroups = emptyList()
                renderGroups()
                refreshOverlay()
                toast("로그아웃했어요")
                Thread {
                    Auth.logout(this@MainActivity)
                    runOnUiThread {
                        if (!destroyed) {
                            paintAccountStatus()
                            currentGroups = emptyList()
                            renderGroups()
                            refreshOverlay()
                        }
                    }
                }.start()
            }
        }
        styleSoft(logoutButton)
        logoutButton.setTextColor(0xFFB3261E.toInt())
        logoutBtn = logoutButton
        root.addView(logoutButton)
        accountForm.addView(TextView(this).apply {
            text = "소셜 로그인은 닉네임만 받아요."
            textSize = 12f
            gravity = Gravity.CENTER
            setPadding(0, dp(10), 0, 0)
        })
        paintAccountStatus()

        // 그룹 탭: 본인 포함 최대 5명, 오버레이 표시는 최대 2개 그룹.
        buildGroupUi(groupPage)

        // 닉네임 · 캐릭터 종류 · 크기 (떠 있는 오버레이에도 바로 반영)
        root.addView(TextView(this).apply {
            text = "닉네임"
            textSize = 17f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setPadding(0, dp(20), 0, 0)
        })
        val nameRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val nameEdit = EditText(this).apply {
            hint = "닉네임 (1~20자)"
            setText(Prefs.myName(this@MainActivity))
            setSingleLine(true)
        }
        nameRow.addView(
            nameEdit,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        nameRow.addView(Button(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(dp(8), 0, 0, 0) }
            text = "저장"
            setOnClickListener {
                val checked = NicknameLogic.validate(nameEdit.text.toString())
                if (!checked.ok) {
                    toast(NicknameLogic.errorMessage(checked.error!!))
                    return@setOnClickListener
                }
                val v = checked.name!!
                nameEdit.setText(v)
                Prefs.setMyName(this@MainActivity, v)
                Prefs.setProfileSyncDirty(this@MainActivity, true)
                stageViews.firstOrNull()?.apply {
                    displayName = v; invalidate()
                }
                paintAccountStatus()
                refreshGroups()
                refreshOverlay()
                syncProfileAndActivity(notifyFailure = true)
                toast("닉네임을 바꿨어요")
            }
        })
        root.addView(nameRow)
        root.addView(TextView(this).apply {
            text = "이름표·그룹·채팅에 반영돼요."
            textSize = 12f
            setTextColor(0xFF6F675E.toInt())
            setPadding(0, dp(4), 0, 0)
        })
        // 상태 메시지·이모지 (오버레이 패널 프로필 탭과 같은 순서)
        root.addView(sectionTitle("상태 메시지"))
        val statusRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val statusEdit = EditText(this).apply {
            hint = "예: 옆자리 지키는 중"
            setText(Prefs.statusMsg(this@MainActivity))
            setSingleLine(true)
        }
        statusRow.addView(
            statusEdit,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        statusRow.addView(Button(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(dp(8), 0, 0, 0) }
            text = "적용"
            setOnClickListener {
                Prefs.setStatusMsg(this@MainActivity, statusEdit.text.toString())
                paintHomeSummary()
                paintProfileHeader()
                refreshOverlay()
                toast("상태 메시지를 바꿨어요")
            }
        })
        root.addView(statusRow)
        root.addView(sectionTitle("상태 이모지"))
        val emojiRow = ChipFlowLayout(this)
        emojiButtonsMain.clear()
        listOf("🌿", "😊", "☕", "🎧", "📚", "💪", "🌙", "🔥").forEach { emoji ->
            val btn = Button(this).apply {
                text = emoji
                textSize = 17f
                setOnClickListener {
                    Prefs.setStatusEmoji(this@MainActivity, emoji)
                    paintEmojiButtonsMain()
                    refreshOverlay()
                }
            }
            emojiButtonsMain.add(emoji to btn)
            emojiRow.addView(btn)
        }
        paintEmojiButtonsMain()
        root.addView(emojiRow)
        root.addView(sectionTitle("활동 · 음악 공유"))
        // 활동 공유 토글(기본 꺼짐). 켜면 지금 쓰는 앱이 자동으로
        // "카카오톡 하는 중"처럼 뜨고, 끄면 서버 문구도 지워진다.
        val shareSwitch = Switch(this).apply {
            text = "활동 공유 (기본 꺼짐)"
            isChecked = Prefs.shareActivity(this@MainActivity)
            setOnCheckedChangeListener { _, v -> onActivityShareToggled(v) }
        }
        activityShareSwitch = shareSwitch
        root.addView(shareSwitch)
        // 세부 눈 토글(기본 켜짐): 상위와 별개로 세부만 정한다.
        val detailSwitch = Switch(this).apply {
            text = "세부 활동 보이기 (눈 토글, 기본 켜짐)"
            isChecked = Prefs.shareActivityDetail(this@MainActivity)
            setOnCheckedChangeListener { _, v -> onActivityDetailToggled(v) }
        }
        activityDetailSwitch = detailSwitch
        root.addView(detailSwitch)
        val shareNote = TextView(this).apply {
            textSize = 12f
            setTextColor(0xFF6F675E.toInt())
        }
        activityShareNote = shareNote
        root.addView(shareNote)
        val usageBtn = Button(this).apply {
            text = "사용정보 접근 켜기"
            setOnClickListener {
                runCatching { startActivity(UsageAccess.settingsIntent()) }
                    .onFailure { toast("설정 화면을 열지 못했어요") }
            }
        }
        styleSoft(usageBtn)
        usageAccessBtn = usageBtn
        root.addView(usageBtn)
        paintActivityShare()
        root.addView(Switch(this).apply {
            text = "음악 공유"
            isChecked = Prefs.shareMusic(this@MainActivity)
            setOnCheckedChangeListener { _, v ->
                Prefs.setShareMusic(this@MainActivity, v)
                refreshOverlay()
            }
        })
        val musicRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val musicEdit = EditText(this).apply {
            hint = "예: 잔잔한 피아노"
            setText(Prefs.musicText(this@MainActivity))
            setSingleLine(true)
        }
        musicRow.addView(
            musicEdit,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        musicRow.addView(Button(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(dp(8), 0, 0, 0) }
            text = "적용"
            setOnClickListener {
                val v = musicEdit.text.toString()
                Prefs.setMusicText(this@MainActivity, v)
                if (v.isNotBlank()) Prefs.setShareMusic(this@MainActivity, true)
                refreshOverlay()
                toast("음악 문구를 바꿨어요")
            }
        })
        root.addView(musicRow)

        // 고급 설정: 오버레이 패널 프로필 탭과 같은 말풍선·소리 항목.
        collapsible(root, "고급 설정 · 말풍선·소리") { section ->
            section.addView(sectionTitle("말풍선"))
            section.addView(pctSlider(
                "말풍선 표시 시간", 50, 200, Prefs.bubbleDurationPct(this),
                { if (it == 100) "보통" else "$it%" },
            ) { v -> Prefs.setBubbleDurationPct(this, v) })
            section.addView(pctSlider(
                "말풍선 글자 크기", 80, 140, Prefs.bubbleSizePct(this),
                { "$it%" },
            ) { v ->
                Prefs.setBubbleSizePct(this, v)
                refreshOverlay()
            })
            section.addView(pctSlider(
                "말풍선 투명도", 40, 100, Prefs.bubbleAlpha(this),
                { "$it%" },
            ) { v ->
                Prefs.setBubbleAlpha(this, v)
                refreshOverlay()
            })
            section.addView(sectionTitle("효과음"))
            section.addView(Switch(this).apply {
                text = "보내기·받기·던지기 소리"
                isChecked = Prefs.soundOn(this@MainActivity)
                setOnCheckedChangeListener { _, v ->
                    Prefs.setSoundOn(this@MainActivity, v)
                }
            })
            section.addView(pctSlider(
                "효과음 볼륨", 0, 100, Prefs.soundVolume(this),
                { "$it" },
            ) { v -> Prefs.setSoundVolume(this, v) })
        }
        root.addView(rowAction(
            "오버레이 설정",
            "홈·그룹·캐릭터·기록·프로필 패널을 화면 위에 열어요",
            LineIcon.SETTINGS,
        ) { openOverlaySettings() })

        // ---------- 캐릭터 탭 (오버레이 패널 캐릭터 탭과 같은 구성) ----------
        root = characterPage
        root.addView(TextView(this).apply {
            text = "캐릭터"
            textSize = 22f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setPadding(0, 0, 0, dp(12))
        })
        // 실제 크기·투명도 미리보기 (오버레이 패널과 동일)
        val previewRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val charPreviewView = CharacterView(this).apply {
            bare = true
            pose = Pose.IDLE
            pixel = Prefs.pixelForLevel(Prefs.sizeLevel(this@MainActivity))
            alpha = Prefs.opacity(this@MainActivity) / 100f
            variant = Prefs.myVariant(this@MainActivity)
            bodyColor = Prefs.myBodyColor(this@MainActivity)
            customArt = Prefs.appliedCustom(this@MainActivity)?.art
        }
        charPreview = charPreviewView
        previewRow.addView(
            charPreviewView,
            LinearLayout.LayoutParams(
                charPreviewView.spriteWidth(), charPreviewView.spriteHeight(),
            ),
        )
        val previewInfo = TextView(this).apply {
            textSize = 14f
            setTextColor(0xFF33302B.toInt())
            setPadding(dp(12), 0, 0, 0)
        }
        charPreviewInfo = previewInfo
        previewRow.addView(
            previewInfo,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        root.addView(previewRow)
        val showSwitch = Switch(this).apply {
            text = "내 캐릭터 표시"
            isChecked = "나" !in Prefs.hiddenChars(this@MainActivity)
            setOnCheckedChangeListener { _, v ->
                val hidden = Prefs.hiddenChars(this@MainActivity).toMutableSet()
                if (v) hidden.remove("나") else hidden.add("나")
                Prefs.setHiddenChars(this@MainActivity, hidden)
                refreshOverlay()
            }
        }
        charShowSwitch = showSwitch
        root.addView(showSwitch)
        root.addView(sectionTitle("캐릭터 위치"))
        val edgeRowMain = ChipFlowLayout(this)
        edgeButtonsMain.clear()
        listOf(
            Edge.BOTTOM to "하단", Edge.TOP to "상단",
            Edge.LEFT to "좌측", Edge.RIGHT to "우측",
        ).forEach { (edge, name) ->
            val btn = Button(this).apply {
                text = name
                setOnClickListener {
                    Prefs.setEdge(this@MainActivity, edge)
                    paintEdgeButtonsMain()
                    refreshOverlay()
                }
            }
            edgeButtonsMain.add(edge to btn)
            edgeRowMain.addView(btn)
        }
        paintEdgeButtonsMain()
        root.addView(edgeRowMain)
        root.addView(mutedText("끌어서 이동 · 길게 누르면 내 화면에서만 고정", 12f))

        val sizeNames = listOf("아주 작게", "작게", "보통", "크게", "아주 크게")
        val sizeLabel = TextView(this).apply {
            text = "캐릭터 크기 · ${sizeNames[Prefs.sizeLevel(this@MainActivity)]}"
            setPadding(0, dp(16), 0, 0)
        }
        root.addView(sizeLabel)
        root.addView(SeekBar(this).apply {
            max = 4
            progress = Prefs.sizeLevel(this@MainActivity)
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(sb: SeekBar?, p: Int, fromUser: Boolean) {
                    Prefs.setSizeLevel(this@MainActivity, p)
                    sizeLabel.text = "캐릭터 크기 · ${sizeNames[p]}"
                    paintCharacterPreviews()
                    refreshOverlay()
                }
                override fun onStartTrackingTouch(sb: SeekBar?) {}
                override fun onStopTrackingTouch(sb: SeekBar?) {}
            })
        })
        // 실제 크기 미리보기: 크기·투명도 슬라이더를 움직이면 바로 바뀐다.
        val sizePreviewRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(4), 0, dp(4))
        }
        val sizePreviewView = CharacterView(this).apply {
            bare = true
            pose = Pose.IDLE
            pixel = Prefs.pixelForLevel(Prefs.sizeLevel(this@MainActivity))
            alpha = Prefs.opacity(this@MainActivity) / 100f
            variant = Prefs.myVariant(this@MainActivity)
            bodyColor = Prefs.myBodyColor(this@MainActivity)
            customArt = Prefs.appliedCustom(this@MainActivity)?.art
        }
        sizePreviewChar = sizePreviewView
        sizePreviewRow.addView(
            sizePreviewView,
            LinearLayout.LayoutParams(
                sizePreviewView.spriteWidth(), sizePreviewView.spriteHeight(),
            ),
        )
        sizePreviewRow.addView(TextView(this).apply {
            text = "실제 크기 미리보기"
            textSize = 13f
            setTextColor(0xFF6F675E.toInt())
            setPadding(dp(12), 0, 0, 0)
        })
        root.addView(sizePreviewRow)
        val opacityLabel = TextView(this).apply {
            text = "캐릭터 투명도 · ${Prefs.opacity(this@MainActivity)}%"
            setPadding(0, dp(12), 0, 0)
        }
        root.addView(opacityLabel)
        root.addView(SeekBar(this).apply {
            max = 70
            progress = Prefs.opacity(this@MainActivity) - 30
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(sb: SeekBar?, p: Int, fromUser: Boolean) {
                    Prefs.setOpacity(this@MainActivity, p + 30)
                    opacityLabel.text = "캐릭터 투명도 · ${p + 30}%"
                    paintCharacterPreviews()
                    refreshOverlay()
                }
                override fun onStartTrackingTouch(sb: SeekBar?) {}
                override fun onStopTrackingTouch(sb: SeekBar?) {}
            })
        })
        root.addView(Switch(this).apply {
            text = "이름표 표시"
            isChecked = Prefs.nameplate(this@MainActivity)
            setOnCheckedChangeListener { _, v ->
                Prefs.setNameplate(this@MainActivity, v)
                refreshOverlay()
            }
        })
        root.addView(TextView(this).apply {
            text = "내 캐릭터 고르기"
            textSize = 17f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setPadding(0, dp(16), 0, dp(4))
        })
        // 종류 칩은 내용 크기 그대로 놓고 8dp 간격으로 줄바꿈한다.
        val variantRows = ChipFlowLayout(this)
        variantButtonsMain.clear()
        PixelData.variantLabels.keys.forEach { variant ->
            val btn = Button(this).apply {
                text = PixelData.variantLabels[variant] ?: variant
                setOnClickListener {
                    // 프리셋을 고르면 자체 캐릭터 적용은 해제된다.
                    Prefs.setMyVariant(this@MainActivity, variant)
                    Prefs.setAppliedCustom(this@MainActivity, null)
                    syncMyCharacter()
                    paintCharacterTab()
                    paintHomeSummary()
                    paintProfileHeader()
                    refreshOverlay()
                }
            }
            variantButtonsMain.add(variant to btn)
            variantRows.addView(btn)
        }
        paintVariantButtonsMain()
        root.addView(variantRows)

        root.addView(sectionTitle("몸통 색"))
        val colorRowMain = ChipFlowLayout(this)
        colorButtonsMain.clear()
        (listOf(0 to "기본") + PixelData.characterColors.map { it.second to it.first })
            .forEach { (color, name) ->
                val btn = Button(this).apply {
                    text = name
                    setOnClickListener {
                        // 몸통 색을 고르면 프리셋으로 돌아간다(자체 캐릭터 해제).
                        Prefs.setMyBodyColor(this@MainActivity, color)
                        Prefs.setAppliedCustom(this@MainActivity, null)
                        syncMyCharacter()
                        paintCharacterTab()
                        paintHomeSummary()
                        paintProfileHeader()
                        refreshOverlay()
                    }
                }
                colorButtonsMain.add(color to btn)
                colorRowMain.addView(btn)
            }
        paintColorButtonsMain()
        root.addView(colorRowMain)

        // 자체 캐릭터: 도트 에디터로 만들거나 공유 탭에서 골라 적용한다.
        // 적용 중이면 프리셋 칩 선택이 풀리고 이 그림이 내 캐릭터가 된다.
        root.addView(sectionTitle("내 도트 캐릭터"))
        val customCard = cardBox(UiTheme.CARD_CREAM)
        customCard.layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { setMargins(0, dp(12), 0, dp(4)) }
        val customRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, 0, 0, dp(4))
        }
        val customPreview = CharacterView(this).apply {
            bare = true
            pixel = 3
            variant = Prefs.myVariant(this@MainActivity)
            bodyColor = Prefs.myBodyColor(this@MainActivity)
        }
        customPreviewChar = customPreview
        customRow.addView(
            customPreview,
            LinearLayout.LayoutParams(
                customPreview.spriteWidth(), customPreview.spriteHeight(),
            ),
        )
        val customCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), 0, 0, 0)
        }
        customCol.addView(TextView(this).apply {
            text = "내 도트 캐릭터"
            textSize = 15f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(0xFF33302B.toInt())
        })
        val customStatus = mutedText("")
        customStatusText = customStatus
        customCol.addView(customStatus)
        customRow.addView(
            customCol,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        customCard.addView(customRow)
        val makeBtn = Button(this).apply {
            text = "도트 만들기"
            setOnClickListener {
                startActivityForResult(
                    CharacterEditorActivity.newIntent(this@MainActivity),
                    REQUEST_CHARACTER,
                )
            }
        }
        stylePrimary(makeBtn)
        val shareBtn = Button(this).apply {
            text = "공유 캐릭터"
            setOnClickListener {
                startActivityForResult(
                    CharacterShareActivity.intent(
                        this@MainActivity, CharacterShareActivity.TAB_SHARE,
                    ),
                    REQUEST_CHARACTER,
                )
            }
        }
        styleSoft(shareBtn)
        val myCharBtn = Button(this).apply {
            text = "내 캐릭터"
            setOnClickListener {
                startActivityForResult(
                    CharacterShareActivity.intent(
                        this@MainActivity, CharacterShareActivity.TAB_MY,
                    ),
                    REQUEST_CHARACTER,
                )
            }
        }
        styleSoft(myCharBtn)
        val customBtnRow = ChipFlowLayout(this)
        listOf(makeBtn, shareBtn, myCharBtn).forEach { btn ->
            customBtnRow.addView(btn)
        }
        customCard.addView(customBtnRow)
        val presetBtn = Button(this).apply {
            text = "프리셋 캐릭터로 돌아가기"
            setOnClickListener {
                Prefs.setAppliedCustom(this@MainActivity, null)
                syncMyCharacter()
                paintVariantButtonsMain()
                paintCustomSection()
                paintHomeSummary()
                paintProfileHeader()
                refreshOverlay()
                toast("프리셋 캐릭터로 돌아왔어요")
            }
        }
        styleSoft(presetBtn)
        customPresetBtn = presetBtn
        customCard.addView(
            presetBtn,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(0, dp(8), 0, dp(4)) },
        )
        root.addView(customCard)
        paintCustomSection()

        root.addView(sectionTitle("상주 주민"))
        root.addView(mutedText(
            "주민은 실제 사람이 아니에요. 상대 탭=말랑공, 내 캐릭터 더블탭=커지기.", 12f,
        ))
        residentSwitchesMain.clear()
        NowPackage.residents.forEach { resident ->
            val headRow = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(0, dp(6), 0, 0)
            }
            headRow.addView(
                TextView(this).apply {
                    text = "${resident.emoji} ${resident.name}\n${resident.personality}"
                    textSize = 14f
                    setTypeface(typeface, android.graphics.Typeface.BOLD)
                    setTextColor(0xFF33302B.toInt())
                },
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
            )
            val residentSwitch = Switch(this).apply {
                text = "표시"
                isChecked = resident.name !in Prefs.hiddenChars(this@MainActivity)
                setOnCheckedChangeListener { _, v ->
                    val hidden = Prefs.hiddenChars(this@MainActivity).toMutableSet()
                    if (v) hidden.remove(resident.name) else hidden.add(resident.name)
                    Prefs.setHiddenChars(this@MainActivity, hidden)
                    refreshOverlay()
                }
            }
            residentSwitchesMain.add(resident.name to residentSwitch)
            headRow.addView(residentSwitch)
            root.addView(headRow)
        }
        root.addView(Switch(this).apply {
            text = "조용히 모드 (자동 말풍선·답장 끄기)"
            isChecked = Prefs.quiet(this@MainActivity)
            setOnCheckedChangeListener { _, v ->
                Prefs.setQuiet(this@MainActivity, v)
                refreshOverlay()
            }
        })

        collapsible(root, "고급 · 순서·숨기기·손님 카드") { section ->
        section.addView(mutedText(
            "앞뒤 순서와 특정 앱에서 숨기기는 오버레이 패널 캐릭터 탭 고급에서 바꿔요.", 12f,
        ))
        // 손님 캐릭터 카드 (설정 패널과 같은 저장소를 쓴다)
        section.addView(TextView(this).apply {
            text = "손님 캐릭터 카드"
            setPadding(0, dp(20), 0, dp(4))
            setTypeface(typeface, android.graphics.Typeface.BOLD)
        })
        section.addView(TextView(this).apply {
            text = "활동 정보는 안 들어가요. 초대하면 하루 머물러요."
            textSize = 13f
        })
        val guestLineEdit = EditText(this).apply {
            hint = "한마디 (최대 ${NowPackage.GUEST_LINE_MAX}자)"
            setText(Prefs.statusMsg(this@MainActivity))
            setSingleLine(true)
        }
        section.addView(guestLineEdit)
        fun myGuestCard() = NowPackage.guestCard(
            variant = Prefs.myVariant(this),
            colorArgb = Prefs.myBodyColor(this),
            name = Prefs.myName(this),
            line = guestLineEdit.text.toString(),
        )
        section.addView(Button(this).apply {
            text = "내 손님 카드 복사"
            setOnClickListener {
                val clip = android.content.ClipData.newPlainText(
                    "UnM 손님 카드", NowPackage.encodeGuest(myGuestCard()),
                )
                getSystemService(android.content.ClipboardManager::class.java)
                    .setPrimaryClip(clip)
                toast("손님 카드를 복사했어요")
            }
        })
        val guestImportEdit = EditText(this).apply {
            hint = "MORAK-GUEST 코드 붙여넣기"
            setSingleLine(true)
            textSize = 13f
        }
        section.addView(guestImportEdit)
        section.addView(Button(this).apply {
            text = "손님 카드 확인하고 초대"
            setOnClickListener {
                val card = NowPackage.decodeGuest(guestImportEdit.text.toString())
                if (card == null) {
                    toast("카드를 읽지 못했어요")
                    return@setOnClickListener
                }
                // 표시 전 확인 다이얼로그
                android.app.AlertDialog.Builder(this@MainActivity)
                    .setTitle("${card.name} 님을 초대할까요?")
                    .setMessage(
                        "${PixelData.variantLabels[card.variant] ?: card.variant}" +
                            (if (card.line.isNotBlank()) "\n\"${card.line}\"" else "") +
                            "\n오늘 온 손님으로 하루 머물러요.",
                    )
                    .setPositiveButton("무대에 초대") { _, _ ->
                        Prefs.setGuestStay(
                            this@MainActivity, card, System.currentTimeMillis(),
                        )
                        refreshOverlay()
                        toast("${card.name} 님이 손님으로 왔어요")
                    }
                    .setNegativeButton("취소", null)
                    .show().also { wrapDialogTitle(it) }
            }
        })
        Prefs.guestStay(this)?.takeIf {
            NowPackage.guestActive(it.arrivedAtMs, System.currentTimeMillis())
        }?.let { stay ->
            section.addView(Button(this).apply {
                text = "답장 카드 복사 (${stay.card.name} 님에게)"
                setOnClickListener {
                    val reply = myGuestCard().copy(
                        line = guestLineEdit.text.toString()
                            .ifBlank { "잘 머물다 가요" },
                    )
                    val clip = android.content.ClipData.newPlainText(
                        "UnM 손님 카드", NowPackage.encodeGuest(reply),
                    )
                    getSystemService(android.content.ClipboardManager::class.java)
                        .setPrimaryClip(clip)
                    toast("답장 카드를 복사했어요")
                }
            })
        }
        section.addView(TextView(this).apply {
            text = "사용법: 내 캐릭터 탭=채팅, 상대 탭=말랑공, 내 캐릭터 더블탭=커지기, 길게 누르기=고정. 하단 탭(홈·그룹·캐릭터·기록·프로필)에서 설정을 바꿔요. 첨부 버튼으로 사진·영상·파일(2MB)을 보낼 수 있어요."
            textSize = 13f
            setPadding(0, dp(20), 0, 0)
            gravity = Gravity.START
        })
        }
        buildRecordUi(recordPage)

        // 셸: 탭 화면(스크롤) + 하단 탭바(홈/그룹/캐릭터/기록/프로필).
        val frame = FrameLayout(this).apply {
            setBackgroundColor(UiTheme.BG)
        }
        listOf(homePage, groupPage, characterPage, recordPage, profilePage).forEach { page ->
            val scroll = ScrollView(this).apply {
                clipChildren = true
                clipToPadding = true
                setBackgroundColor(UiTheme.BG)
                addView(page)
                visibility = View.GONE
            }
            tabScrolls.add(scroll)
            frame.addView(
                scroll,
                FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT,
                ),
            )
        }
        val tabBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setBackgroundColor(0xFFFFFCF7.toInt())
            // 아래 패딩은 선택 탭 그림자(elevation 3dp)가 창 경계에서
            // 잘리지 않을 만큼 둔다. 시스템 내비게이션 바 인셋은
            // shell 인셋 리스너가 아래 패딩에 더한다.
            setPadding(dp(8), dp(6), dp(8), dp(12))
            elevation = dp(6).toFloat()
            clipChildren = true
            clipToPadding = true
        }
        listOf(
            LineIcon.HOME to "홈", LineIcon.USERS to "그룹",
            LineIcon.CHARACTER to "캐릭터", LineIcon.NOTE to "기록",
            LineIcon.USER to "프로필",
        ).forEachIndexed { index, (icon, label) ->
            val iconText = LineIconView(this, icon, 0xFF6F675E.toInt()).apply {
                layoutParams = LinearLayout.LayoutParams(dp(22), dp(22))
            }
            val labelText = TextView(this).apply {
                text = label
                textSize = 12f
                gravity = Gravity.CENTER
            }
            val item = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                // 라벨 아래 여백을 둬 글자 밑부분이 박스 경계에 붙지 않는다.
                setPadding(dp(2), dp(5), dp(2), dp(5))
                isClickable = true
                isFocusable = true
                contentDescription = "$label 탭"
                setOnClickListener { selectTab(index) }
                addView(iconText)
                addView(labelText)
            }
            tabItems.add(item)
            tabIcons.add(iconText)
            tabLabels.add(labelText)
            tabBar.addView(
                item,
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                    .apply { setMargins(dp(2), 0, dp(2), 0) },
            )
        }
        val shell = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(UiTheme.BG)
        }
        shell.addView(
            frame,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f,
            ),
        )
        shell.addView(View(this).apply {
            setBackgroundColor(UiTheme.UNSELECTED_BORDER)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(1),
            )
        })
        shell.addView(tabBar)
        // 제스처/버튼 내비게이션 바가 탭바 아래를 덮지 않게 인셋만큼
        // 탭바 아래 패딩을 늘린다(버튼 밑부분 잘림 방지).
        shell.setOnApplyWindowInsetsListener { _, insets ->
            val navBottom = if (Build.VERSION.SDK_INT >= 30) {
                insets.getInsets(
                    android.view.WindowInsets.Type.navigationBars(),
                ).bottom
            } else {
                @Suppress("DEPRECATION") insets.systemWindowInsetBottom
            }
            tabBar.setPadding(dp(8), dp(6), dp(8), dp(12) + navBottom)
            insets
        }
        softenTree(shell)
        setContentView(shell)
        // 첫 진입 탭 표시. 그룹 목록은 buildGroupUi가 이미 불러오므로
        // 여기서 다시 부르지 않는다.
        selectTab(currentTab, refreshGroup = false)
    }

    // ---------- 부드러운 카드/칩 스타일 ----------
    // 버튼은 핵심 액션에만 진한 알약으로, 나머지는 옅은 칩·탭 가능한 행으로
    // 둔다. 위계는 UiTheme대로 명도차+테두리+그림자로 만든다.

    private fun pillBg(color: Int): GradientDrawable = GradientDrawable().apply {
        cornerRadius = dp(999).toFloat()
        setColor(color)
    }

    /** 핵심 액션 버튼: 진한 보라 알약. */
    private fun stylePrimary(btn: Button): Button = btn.apply {
        tag = TAG_STYLED
        background = with(UiTheme) { pillBg(UiTheme.PRIMARY, UiTheme.PRIMARY_BORDER) }
        setTextColor(UiTheme.ON_SELECTED)
        setTypeface(typeface, android.graphics.Typeface.BOLD)
        isAllCaps = false
        stateListAnimator = null
        elevation = dp(3).toFloat()
        minHeight = dp(36)
        minimumHeight = dp(36)
        minWidth = 0
        minimumWidth = 0
        // 좁은 칸에서는 …로 자르지 않고 줄바꿈해 라벨을 전부 보여준다.
        // 너비는 글씨+좌우 패딩만큼만, 높이는 36dp로 둔다.
        setSingleLine(false)
        ellipsize = null
        breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
        gravity = Gravity.CENTER
        includeFontPadding = false
        setPadding(dp(16), dp(4), dp(16), dp(4))
    }

    /** 보조 액션: 옅은 보라빛 알약. 회색 네모 버튼을 쓰지 않는다. */
    private fun styleSoft(btn: Button): Button = btn.apply {
        tag = TAG_STYLED
        background = with(UiTheme) { pillBg(UiTheme.SOFT, UiTheme.SOFT_BORDER) }
        setTextColor(UiTheme.ACCENT)
        isAllCaps = false
        stateListAnimator = null
        elevation = dp(2).toFloat()
        minHeight = dp(36)
        minimumHeight = dp(36)
        minWidth = 0
        minimumWidth = 0
        setSingleLine(false)
        ellipsize = null
        breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
        gravity = Gravity.CENTER
        includeFontPadding = false
        setPadding(dp(16), dp(4), dp(16), dp(4))
    }

    /** 선택 칩(캐릭터 종류·모드·상태): 선택되면 주색으로 채운다. */
    private fun styleChip(btn: Button, selected: Boolean): Button = btn.apply {
        tag = TAG_STYLED
        background = with(UiTheme) {
            if (selected) {
                pillBg(UiTheme.SELECTED, UiTheme.SELECTED_BORDER)
            } else {
                pillBg(UiTheme.UNSELECTED, UiTheme.UNSELECTED_BORDER)
            }
        }
        setTextColor(
            if (selected) UiTheme.ON_SELECTED else UiTheme.TEXT,
        )
        setTypeface(
            typeface,
            if (selected) android.graphics.Typeface.BOLD
            else android.graphics.Typeface.NORMAL,
        )
        isAllCaps = false
        stateListAnimator = null
        elevation = dp(if (selected) 3 else 1).toFloat()
        minHeight = dp(36)
        minimumHeight = dp(36)
        minWidth = 0
        minimumWidth = 0
        setSingleLine(false)
        ellipsize = null
        breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
        gravity = Gravity.CENTER
        includeFontPadding = false
        textSize = 13f
        setPadding(dp(14), dp(3), dp(14), dp(3))
    }

    /** 입력칸: 밑줄 대신 둥근 옅은 채움. */
    private fun styleInput(edit: EditText): EditText = edit.apply {
        background = GradientDrawable().apply {
            cornerRadius = dp(14).toFloat()
            setColor(UiTheme.INPUT_BG)
            setStroke(dp(1), UiTheme.INPUT_BORDER)
        }
        elevation = dp(1).toFloat()
        setPadding(dp(12), dp(7), dp(12), dp(7))
        minHeight = dp(36)
        minWidth = 0
        textSize = 15f
        setHintTextColor(0xFFA79C8F.toInt())
        // 행 안에서 가중치를 받은 입력칸(닉네임·그룹 만들기/가입)은
        // 그 레이아웃을 유지한다. 없을 때만 전체 너비로 둔다.
        if (layoutParams == null) {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(0, dp(4), 0, dp(4)) }
        }
    }

    /**
     * 화면 트리를 훑어 기본 회색 버튼·입력칸을 부드러운 스타일로 바꾼다.
     * 이미 스타일을 준 뷰(tag)는 건드리지 않는다. 그룹 카드처럼 나중에
     * 다시 그려지는 영역은 renderGroups가 다시 호출한다.
     */
    private fun softenTree(view: View) {
        // 그림자는 중간 컨테이너에서 끊기지 않게, 스크롤 뷰포트만
        // 경계로 유지한다(UiTheme.fixShadowClip).
        with(UiTheme) { view.fixShadowClip() }
        // 세로로 쌓인 박스 요소끼리 붙지 않게 위아래 마진을 최소 4dp씩
        // 확보한다(이웃과 합쳐 8dp 간격). 흐름 레이아웃 안의 칩은
        // 자체 간격이 있어 건드리지 않는다.
        if ((view is Button || view is Switch || view is EditText) &&
            view.parent !is ChipFlowLayout
        ) {
            (view.layoutParams as? LinearLayout.LayoutParams)?.let { lp ->
                lp.topMargin = maxOf(lp.topMargin, dp(5))
                lp.bottomMargin = maxOf(lp.bottomMargin, dp(5))
            }
        }
        when (view) {
            is Button -> if (view.tag != TAG_STYLED) styleSoft(view)
            is EditText -> styleInput(view)
            is Switch -> {
                // 긴 라벨(조용히 모드 등)이 스위치 옆에서 잘리지 않게 줄바꿈.
                view.setSingleLine(false)
                view.ellipsize = null
                view.breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
                if (view.minHeight < dp(40)) view.minHeight = dp(40)
                val checked = intArrayOf(android.R.attr.state_checked)
                val unchecked = intArrayOf()
                view.thumbTintList = ColorStateList(
                    arrayOf(checked, unchecked),
                    intArrayOf(UiTheme.SELECTED, 0xFFB8A88F.toInt()),
                )
                view.trackTintList = ColorStateList(
                    arrayOf(checked, unchecked),
                    intArrayOf(0xFFC9B8E2.toInt(), 0xFFD8CBB8.toInt()),
                )
            }
            // 제목·설명·이름 등 표시 텍스트는 … 없이 전부 줄바꿈으로 보인다.
            // (긴 닉네임·그룹명·상태 메시지도 요소 밖으로 나가지 않는다.)
            is TextView -> {
                view.setSingleLine(false)
                view.ellipsize = null
                view.breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
            }
            is SeekBar -> {
                view.progressTintList =
                    ColorStateList.valueOf(0xFF6D5A7E.toInt())
                view.thumbTintList =
                    ColorStateList.valueOf(0xFF6D5A7E.toInt())
            }
        }
        if (view is android.view.ViewGroup) {
            for (i in 0 until view.childCount) softenTree(view.getChildAt(i))
        }
    }

    /** 둥근 카드: 배경과 구분되게 테두리+그림자를 준다. */
    private fun cardBox(fill: Int = UiTheme.CARD): LinearLayout =
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(10), dp(14), dp(10))
            with(UiTheme) { asCard(fill) }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(0, 0, 0, dp(10)) }
        }

    private fun cardTitle(text: String, icon: LineIcon? = null): View {
        val title = TextView(this).apply {
            this.text = text
            textSize = 16f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(0xFF33302B.toInt())
        }
        if (icon == null) return title
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            addView(
                LineIconView(this@MainActivity, icon, 0xFF6D5A7E.toInt()),
                LinearLayout.LayoutParams(dp(20), dp(20)).apply {
                    setMargins(0, 0, dp(8), 0)
                },
            )
            addView(
                title,
                LinearLayout.LayoutParams(
                    0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f,
                ),
            )
        }
    }

    private fun mutedText(text: String, size: Float = 13f): TextView =
        TextView(this).apply {
            this.text = text
            textSize = size
            setTextColor(0xFF6F675E.toInt())
        }

    private fun chevronIcon(): LineIconView =
        LineIconView(this, LineIcon.CHEVRON_RIGHT, UiTheme.MUTED).apply {
            layoutParams = LinearLayout.LayoutParams(dp(22), dp(22)).apply {
                setMargins(dp(8), 0, 0, 0)
            }
        }

    /** 탭 가능한 행 카드: 제목·설명 + 오른쪽 꺾쇠. 버튼 대신 쓴다. */
    private fun rowAction(
        title: String,
        sub: String?,
        icon: LineIcon? = null,
        onClick: () -> Unit,
    ): LinearLayout {
        val row = cardBox()
        row.orientation = LinearLayout.HORIZONTAL
        row.gravity = Gravity.CENTER_VERTICAL
        row.isClickable = true
        row.isFocusable = true
        row.setOnClickListener { onClick() }
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        col.addView(TextView(this).apply {
            text = title
            textSize = 15f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(0xFF33302B.toInt())
        })
        if (sub != null) col.addView(mutedText(sub))
        if (icon != null) row.addView(
            LineIconView(this, icon, 0xFF6D5A7E.toInt()),
            LinearLayout.LayoutParams(dp(22), dp(22)).apply {
                setMargins(0, 0, dp(12), 0)
            },
        )
        row.addView(
            col,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        row.addView(chevronIcon())
        return row
    }

    // ---------- 상태·오늘 기록 요약 (홈/프로필/기록 공용) ----------

    /**
     * 내 유효 상태. 수동이면 그 값, 자동이면 오버레이와 같은 판정을 쓴다.
     * 앱 화면을 보고 있는 동안은 상호작용으로 쳐서, 오버레이를 한 번도
     * 안 띄운 기기에서 오프라인으로 잘못 보이지 않게 한다(표시 전용).
     */
    private fun effectivePresenceMain(): String {
        if (Prefs.presenceMode(this) == "manual") return Prefs.presence(this)
        val screenOn = runCatching {
            getSystemService(PowerManager::class.java).isInteractive
        }.getOrDefault(true)
        return PresenceJudge.judge(
            screenOn = screenOn,
            lastInteractionAt = maxOf(Prefs.lastInteractionAt(this), activitySeenAt),
            screenOffAt = Prefs.screenOffAt(this),
            now = System.currentTimeMillis(),
            awayMinutes = Prefs.awayMinutes(this),
        )
    }

    private fun poseForPresence(presence: String): Pose = when (presence) {
        PresenceJudge.AWAY -> Pose.DOZE
        PresenceJudge.OFFLINE -> Pose.SLEEP
        else -> Pose.IDLE
    }

    private fun myVariantLabel(): String =
        Prefs.appliedCustom(this)?.art?.name
            ?: PixelData.variantLabels[Prefs.myVariant(this)]
            ?: Prefs.myVariant(this)

    /** 탭 안 구역 제목. 오버레이 패널 label과 같은 위계로 둔다. */
    private fun sectionTitle(text: String): TextView = TextView(this).apply {
        this.text = text
        textSize = 15f
        setTypeface(typeface, android.graphics.Typeface.BOLD)
        setTextColor(0xFF33302B.toInt())
        setPadding(0, dp(16), 0, dp(4))
    }

    /** 제목 + 값 + 슬라이더 한 묶음(오버레이 sliderRow와 같은 모양). */
    private fun pctSlider(
        title: String,
        min: Int,
        max: Int,
        value: Int,
        format: (Int) -> String,
        onChange: (Int) -> Unit,
    ): LinearLayout {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val head = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        head.addView(
            TextView(this).apply {
                text = title
                textSize = 14f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                setTextColor(0xFF33302B.toInt())
                setPadding(0, dp(8), 0, dp(4))
            },
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        val valueText = TextView(this).apply {
            text = format(value)
            textSize = 13f
            gravity = Gravity.END
            setTextColor(0xFF6F675E.toInt())
            setPadding(dp(8), dp(7), 0, dp(2))
        }
        head.addView(valueText)
        box.addView(head)
        box.addView(SeekBar(this).apply {
            this.max = max - min
            progress = value - min
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(sb: SeekBar?, p: Int, fromUser: Boolean) {
                    val v = p + min
                    valueText.text = format(v)
                    onChange(v)
                }
                override fun onStartTrackingTouch(sb: SeekBar?) {}
                override fun onStopTrackingTouch(sb: SeekBar?) {}
            })
        })
        return box
    }

    private fun paintEmojiButtonsMain() {
        val cur = Prefs.statusEmoji(this)
        emojiButtonsMain.forEach { (emoji, btn) -> styleChip(btn, emoji == cur) }
    }

    private fun paintEdgeButtonsMain() {
        val cur = Prefs.edge(this)
        edgeButtonsMain.forEach { (edge, btn) -> styleChip(btn, edge == cur) }
    }

    private fun paintColorButtonsMain() {
        val cur = Prefs.myBodyColor(this)
        val customApplied = Prefs.appliedCustom(this) != null
        colorButtonsMain.forEach { (color, btn) ->
            styleChip(btn, !customApplied && color == cur)
        }
    }

    /**
     * 캐릭터 탭 미리보기 두 곳(상단·실제 크기)을 현재 크기·투명도·
     * 종류·색·자체 캐릭터로 다시 그린다. 오버레이 패널과 같은 실제
     * 픽셀 크기를 쓴다.
     */
    private fun paintCharacterPreviews() {
        val applied = Prefs.appliedCustom(this)
        listOf(charPreview, sizePreviewChar).forEach { view ->
            view ?: return@forEach
            view.pixel = Prefs.pixelForLevel(Prefs.sizeLevel(this))
            view.alpha = Prefs.opacity(this) / 100f
            view.variant = Prefs.myVariant(this)
            view.bodyColor = Prefs.myBodyColor(this)
            view.customArt = applied?.art
            view.layoutParams = LinearLayout.LayoutParams(
                view.spriteWidth(), view.spriteHeight(),
            )
            view.invalidate()
        }
        val msg = Prefs.statusMsg(this)
        charPreviewInfo?.text = "${Prefs.statusEmoji(this)} " +
            "${Prefs.myName(this)} · " +
            PresenceJudge.label(effectivePresenceMain()) +
            (if (msg.isNotBlank()) "\n$msg" else "") +
            "\n${myVariantLabel()} 캐릭터"
    }

    /** 캐릭터 탭 전체를 현재 저장값으로 맞춘다(탭 진입·변경 직후). */
    private fun paintCharacterTab() {
        paintCharacterPreviews()
        paintVariantButtonsMain()
        paintColorButtonsMain()
        paintEdgeButtonsMain()
        paintCustomSection()
        charShowSwitch?.let { switch ->
            val want = "나" !in Prefs.hiddenChars(this)
            if (switch.isChecked != want) switch.isChecked = want
        }
        val hidden = Prefs.hiddenChars(this)
        residentSwitchesMain.forEach { (name, switch) ->
            val want = name !in hidden
            if (switch.isChecked != want) switch.isChecked = want
        }
    }

    /** 프리셋 칩 선택 표시. 자체 캐릭터 적용 중이면 어느 칩도 선택되지 않는다. */
    private fun paintVariantButtonsMain() {
        val cur = Prefs.myVariant(this)
        val customApplied = Prefs.appliedCustom(this) != null
        variantButtonsMain.forEach { (variant, btn) ->
            styleChip(btn, !customApplied && variant == cur)
        }
    }

    /** 자체 캐릭터 카드(미리보기·상태·프리셋 복귀 버튼)를 다시 그린다. */
    private fun paintCustomSection() {
        val applied = Prefs.appliedCustom(this)
        customPreviewChar?.let { view ->
            view.variant = Prefs.myVariant(this)
            view.bodyColor = Prefs.myBodyColor(this)
            view.customArt = applied?.art
            view.invalidate()
        }
        customStatusText?.text = when {
            applied == null ->
                "직접 그리거나 공유 탭에서 골라 적용할 수 있어요."
            applied.source == "mine" ->
                "\"${applied.art.name}\" 적용 중 · 내가 만든 캐릭터"
            else ->
                "\"${applied.art.name}\" 적용 중 · 공유 캐릭터"
        }
        customPresetBtn?.visibility =
            if (applied != null) View.VISIBLE else View.GONE
        // 홈 앱 안 모드 무대의 내 캐릭터도 함께 맞춘다.
        stageViews.firstOrNull()?.let { view ->
            view.variant = Prefs.myVariant(this)
            view.bodyColor = Prefs.myBodyColor(this)
            view.customArt = applied?.art
            view.invalidate()
        }
    }

    /**
     * 로그인 직후 서버 캐릭터 상태를 로컬에 맞춘다(백그라운드 스레드).
     * 서버에 적용 중인 자체 캐릭터가 있으면 그걸 쓰고, 없는데 로컬에만
     * 있으면 다시 적용을 시도한다(숨김·삭제됐으면 프리셋으로 돌아간다).
     * 둘 다 없으면 로컬 프리셋을 서버에 올린다. 프리셋을 무조건 올리면
     * 서버의 자체 캐릭터 적용이 지워지므로 순서가 중요하다.
     */
    private fun adoptServerCharacter(user: Auth.User) {
        val server = user.customCharacter
        val local = Prefs.appliedCustom(this)
        when {
            server != null -> Prefs.setAppliedCustom(this, server)
            local != null -> {
                runCatching {
                    Auth.applyCustomCharacter(this, local.source, local.id)
                }.onSuccess { Prefs.setAppliedCustom(this, it) }
                    .onFailure {
                        Prefs.setAppliedCustom(this, null)
                        runCatching {
                            Auth.updateMyCharacter(
                                this, Prefs.myVariant(this), Prefs.myBodyColor(this),
                            )
                        }
                    }
            }
            else -> runCatching {
                Auth.updateMyCharacter(
                    this, Prefs.myVariant(this), Prefs.myBodyColor(this),
                )
            }
        }
    }

    private fun timeText(ms: Long): String =
        Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault())
            .format(DateTimeFormatter.ofPattern("HH:mm"))

    /** 오늘 기록 한 줄. 캠페인 OFF·가림 모드에서는 숫자를 내지 않는다. */
    private fun todaySummaryText(): String {
        if (!Prefs.campaignOn(this)) {
            return "감연 캠페인이 꺼져 있어요"
        }
        if (Prefs.coverMode(this)) return "가림 모드라 숫자를 숨겼어요"
        val now = System.currentTimeMillis()
        val records = Prefs.quitRecords(this)
        val today = QuitDomain.todayCount(records, now, ZoneId.systemDefault())
            ?: return "오늘 아직 기록이 없어요"
        val last = QuitDomain.lastPlusToday(records, now, ZoneId.systemDefault())
        return "오늘 ${today}개비" +
            (last?.let { " · 마지막 ${timeText(it)}" } ?: "")
    }

    private fun paintMyChar(view: CharacterView?) {
        view ?: return
        view.variant = Prefs.myVariant(this)
        view.bodyColor = Prefs.myBodyColor(this)
        view.customArt = Prefs.appliedCustom(this)?.art
        view.pose = poseForPresence(effectivePresenceMain())
        view.invalidate()
    }

    // ---------- 홈 요약 카드 ----------

    private fun buildHomeCards(page: LinearLayout) {
        // 내 프로필 카드 -> 프로필 탭
        val profileCard = cardBox()
        profileCard.orientation = LinearLayout.HORIZONTAL
        profileCard.gravity = Gravity.CENTER_VERTICAL
        profileCard.isClickable = true
        profileCard.isFocusable = true
        profileCard.setOnClickListener { selectTab(TAB_PROFILE) }
        val myChar = CharacterView(this).apply {
            bare = true
            pixel = 3
            variant = Prefs.myVariant(this@MainActivity)
            bodyColor = Prefs.myBodyColor(this@MainActivity)
        }
        homeMyChar = myChar
        profileCard.addView(
            myChar,
            LinearLayout.LayoutParams(myChar.spriteWidth(), myChar.spriteHeight()),
        )
        val profileCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), 0, 0, 0)
        }
        val nameText = TextView(this).apply {
            textSize = 17f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(0xFF33302B.toInt())
        }
        val subText = mutedText("")
        homeMyNameText = nameText
        homeMySubText = subText
        profileCol.addView(nameText)
        profileCol.addView(subText)
        profileCard.addView(
            profileCol,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        profileCard.addView(chevronIcon())
        page.addView(profileCard)

        // 그룹 멤버 현황 -> 그룹 탭
        val groupCard = cardBox()
        groupCard.isClickable = true
        groupCard.isFocusable = true
        groupCard.setOnClickListener { selectTab(TAB_GROUP) }
        val groupTitleRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        groupTitleRow.addView(
            cardTitle("옆자리 친구", LineIcon.USERS),
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        groupTitleRow.addView(chevronIcon())
        groupCard.addView(groupTitleRow)
        val groupText = mutedText("", 14f).apply { setPadding(0, dp(6), 0, 0) }
        homeGroupText = groupText
        groupCard.addView(groupText)
        page.addView(groupCard)

        // 오늘 기록 -> 기록 탭 (감연 캠페인 ON일 때만 보인다)
        val todayCard = cardBox(UiTheme.CARD_CREAM)
        homeTodayCard = todayCard
        todayCard.isClickable = true
        todayCard.isFocusable = true
        todayCard.setOnClickListener { selectTab(TAB_RECORD) }
        val todayTitleRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        todayTitleRow.addView(
            cardTitle("오늘 기록", LineIcon.NOTE),
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        todayTitleRow.addView(chevronIcon())
        todayCard.addView(todayTitleRow)
        val todayText = mutedText("", 14f).apply { setPadding(0, dp(6), 0, 0) }
        homeTodayText = todayText
        todayCard.addView(todayText)
        page.addView(todayCard)
    }

    private fun paintHomeSummary() {
        paintMyChar(homeMyChar)
        homeMyNameText?.text = Prefs.myName(this)
        val statusMsg = Prefs.statusMsg(this)
        homeMySubText?.text =
            "${PresenceJudge.label(effectivePresenceMain())} · ${myVariantLabel()} 캐릭터" +
                if (statusMsg.isNotBlank()) "\n$statusMsg" else ""
        homeTodayCard?.visibility =
            if (Prefs.campaignOn(this)) View.VISIBLE else View.GONE
        homeTodayText?.text = todaySummaryText()
        val me = Auth.loadUser(this)
        val homeText: CharSequence = when {
            me == null -> "로그인하면 친구 캐릭터가 옆자리에 떠요"
            currentGroups.isEmpty() ->
                "아직 그룹이 없어요. 그룹을 만들거나 그룹코드로 가입해 보세요"
            else -> {
                val members = GroupLogic.displayMembers(currentGroups, me.id)
                if (members.isEmpty()) {
                    "표시 중인 친구가 없어요. 그룹 탭에서 표시를 켜 보세요"
                } else {
                    val online = members.count { it.member.presence == "online" }
                    val builder = android.text.SpannableStringBuilder()
                    builder.append("친구 ${members.size}명 · 활동중 ${online}명")
                    members.forEach { display ->
                        builder.append(
                            "\n· ${display.member.name} — " +
                                GroupLogic.presenceLabel(display.member.presence),
                        )
                        // 상위는 공유를 켠 친구만, 세부는 눈까지 뜬
                        // 친구만 지금 활동이 함께 보인다. 세부 링크가
                        // 있으면 활동 문구를 눌러 그 링크로 이동한다.
                        val activity = AutoActivityLogic.memberActivityText(
                            display.member.activityShare,
                            display.member.activity,
                            display.member.activityDetailShare,
                            display.member.activityDetail,
                        )
                        if (activity != null) {
                            val link = AutoActivityLogic.memberActivityLink(
                                display.member.activityShare,
                                display.member.activityDetailShare,
                                display.member.activityDetail,
                                display.member.activityDetailUrl,
                            )
                            val start = builder.length
                            builder.append(
                                if (link != null) " · $activity 🔗" else " · $activity",
                            )
                            if (link != null) {
                                builder.setSpan(
                                    object : android.text.style.ClickableSpan() {
                                        override fun onClick(widget: View) {
                                            runCatching {
                                                startActivity(
                                                    Intent(
                                                        Intent.ACTION_VIEW,
                                                        Uri.parse(link),
                                                    ),
                                                )
                                            }.onFailure {
                                                toast("링크를 열지 못했어요")
                                            }
                                        }
                                    },
                                    start, builder.length,
                                    android.text.Spanned.SPAN_EXCLUSIVE_EXCLUSIVE,
                                )
                            }
                        }
                    }
                    builder
                }
            }
        }
        homeGroupText?.apply {
            text = homeText
            movementMethod = android.text.method.LinkMovementMethod.getInstance()
        }
    }

    // ---------- 프로필 탭 헤더 ----------

    private fun buildProfileHeader(page: LinearLayout) {
        page.addView(TextView(this).apply {
            text = "프로필"
            textSize = 22f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setPadding(0, 0, 0, dp(12))
        })
        val card = cardBox()
        card.orientation = LinearLayout.HORIZONTAL
        card.gravity = Gravity.CENTER_VERTICAL
        val char = CharacterView(this).apply {
            bare = true
            pixel = 4
            variant = Prefs.myVariant(this@MainActivity)
            bodyColor = Prefs.myBodyColor(this@MainActivity)
        }
        profileChar = char
        card.addView(
            char,
            LinearLayout.LayoutParams(char.spriteWidth(), char.spriteHeight()),
        )
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), 0, 0, 0)
        }
        val nameText = TextView(this).apply {
            textSize = 20f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(0xFF33302B.toInt())
        }
        val subText = mutedText("", 14f)
        val todayText = mutedText("", 14f)
        profileNameText = nameText
        profileSubText = subText
        profileTodayText = todayText
        col.addView(nameText)
        col.addView(subText)
        col.addView(todayText)
        card.addView(
            col,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        page.addView(card)

        // 상태: 자동 판정이 기본, 누르면 수동 고정 (오버레이 설정과 같은 저장소)
        page.addView(TextView(this).apply {
            text = "내 상태"
            textSize = 15f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setPadding(0, dp(4), 0, dp(8))
        })
        val presenceRow = ChipFlowLayout(this)
        presenceButtons.clear()
        listOf(
            "auto" to "자동",
            PresenceJudge.ONLINE to "활동중",
            PresenceJudge.AWAY to "자리비움",
            PresenceJudge.OFFLINE to "오프라인",
        ).forEach { (key, label) ->
            val btn = Button(this).apply {
                text = label
                setOnClickListener {
                    if (key == "auto") Prefs.setPresenceMode(this@MainActivity, "auto")
                    else Prefs.setManualPresence(this@MainActivity, key)
                    refreshOverlay()
                    paintProfileHeader()
                    paintHomeSummary()
                }
            }
            presenceButtons.add(key to btn)
            presenceRow.addView(btn)
        }
        page.addView(presenceRow)
        page.addView(mutedText("자동이면 화면 사용에 따라 바뀌어요.", 12f).apply {
            setPadding(0, dp(6), 0, dp(4))
        })
        page.addView(sectionTitle("자리비움까지 (자동)"))
        val awayRow = ChipFlowLayout(this)
        awayButtonsMain.clear()
        listOf(0, 3, 5, 10, 30).forEach { minutes ->
            val btn = Button(this).apply {
                text = if (minutes == 0) "끔" else "${minutes}분"
                setOnClickListener {
                    Prefs.setAwayMinutes(this@MainActivity, minutes)
                    paintProfileHeader()
                    refreshOverlay()
                }
            }
            awayButtonsMain.add(minutes to btn)
            awayRow.addView(btn)
        }
        page.addView(awayRow)
    }

    private fun paintProfileHeader() {
        paintMyChar(profileChar)
        profileNameText?.text = Prefs.myName(this)
        val manual = Prefs.presenceMode(this) == "manual"
        val statusMsg = Prefs.statusMsg(this)
        profileSubText?.text =
            "${PresenceJudge.label(effectivePresenceMain())} " +
                "(${if (manual) "수동" else "자동"}) · ${myVariantLabel()} 캐릭터" +
                if (statusMsg.isNotBlank()) "\n$statusMsg" else ""
        profileTodayText?.visibility =
            if (Prefs.campaignOn(this)) View.VISIBLE else View.GONE
        profileTodayText?.text = todaySummaryText()
        val selectedKey = if (manual) Prefs.presence(this) else "auto"
        presenceButtons.forEach { (key, btn) -> styleChip(btn, key == selectedKey) }
        val awayMin = Prefs.awayMinutes(this)
        awayButtonsMain.forEach { (minutes, btn) ->
            styleChip(btn, !manual && minutes == awayMin)
            btn.alpha = if (manual) 0.55f else 1f
        }
    }

    /** 오버레이 설정 패널 열기. 안 떠 있으면 캐릭터와 함께 띄운다. */
    private fun openOverlaySettings() {
        if (!Settings.canDrawOverlays(this)) {
            toast("먼저 \"다른 앱 위에 표시\" 권한을 허용해 주세요")
            requestOverlayPermission()
            return
        }
        if (Build.VERSION.SDK_INT >= 33) {
            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 1)
        }
        val intent = Intent(this, OverlayService::class.java)
            .setAction(OverlayService.ACTION_OPEN_SETTINGS)
        if (!OverlayService.isRunning &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
        ) {
            startForegroundService(intent)
        } else {
            startService(intent)
        }
    }

    /** 기록 탭 캠페인 토글·구분 버튼을 현재 상태로 다시 그린다. */
    private fun paintCampaignUi() {
        val on = Prefs.campaignOn(this)
        campaignSwitch?.let { switch ->
            if (switch.isChecked != on) {
                switch.setOnCheckedChangeListener(null)
                switch.isChecked = on
                switch.setOnCheckedChangeListener { _, v ->
                    if (v == Prefs.campaignOn(this@MainActivity)) {
                        return@setOnCheckedChangeListener
                    }
                    Prefs.setCampaignOn(this@MainActivity, v)
                    paintCampaignUi()
                    paintHomeSummary()
                    paintProfileHeader()
                    paintRecord()
                    refreshOverlay()
                }
            }
        }
        campaignSubBox?.visibility = if (on) View.VISIBLE else View.GONE
        val cur = Prefs.quitMode(this)
        campaignFlavorButtons.forEach { (mode, btn) -> styleChip(btn, mode == cur) }
    }

    // ---------- 기록 탭 ----------

    private fun buildRecordUi(page: LinearLayout) {
        page.addView(TextView(this).apply {
            text = "기록"
            textSize = 22f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setPadding(0, 0, 0, dp(4))
        })
        val modeText = mutedText("", 14f).apply { setPadding(0, 0, 0, dp(12)) }
        recordModeText = modeText
        page.addView(modeText)

        // 감연 캠페인 설정은 기록 탭에만 둔다(프로필 중복 제거).
        // 기본 OFF인 선택 기능이라 켰을 때만 +1/-1·요즘의 나가 나타나고,
        // 꺼도 기록은 남는다.
        val campaignTitle = TextView(this).apply {
            text = "감연 캠페인"
            textSize = 15f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setPadding(0, dp(8), 0, dp(4))
        }
        page.addView(campaignTitle)
        val campaignSwitchView = Switch(this).apply {
            text = "감연 캠페인 켜기"
            isChecked = Prefs.campaignOn(this@MainActivity)
            setOnCheckedChangeListener { _, v ->
                if (v == Prefs.campaignOn(this@MainActivity)) {
                    return@setOnCheckedChangeListener
                }
                Prefs.setCampaignOn(this@MainActivity, v)
                paintCampaignUi()
                paintHomeSummary()
                paintProfileHeader()
                paintRecord()
                refreshOverlay()
            }
        }
        campaignSwitch = campaignSwitchView
        page.addView(campaignSwitchView)
        page.addView(TextView(this).apply {
            text = "기본은 꺼짐이에요. 켜면 피웠을 때 +1, 잘못 눌렀을 때 -1만으로 " +
                "기록하고, 기록이 쌓이면 요즘의 나가 같이 걸어요. " +
                "꺼도 기록은 그대로 남아 있어요."
            textSize = 13f
            setTextColor(0xFF6F675E.toInt())
            setPadding(0, dp(4), 0, 0)
        })
        val campaignSub = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        campaignSubBox = campaignSub
        val flavorRow = ChipFlowLayout(this)
        campaignFlavorButtons.clear()
        listOf(
            QuitMode.REDUCE to "줄이는 연습",
            QuitMode.QUIT to "끊는 중",
        ).forEach { (mode, name) ->
            val btn = Button(this).apply {
                text = name
                setOnClickListener {
                    Prefs.setQuitMode(this@MainActivity, mode)
                    paintCampaignUi()
                    paintHomeSummary()
                    paintProfileHeader()
                    paintRecord()
                    refreshOverlay()
                }
            }
            campaignFlavorButtons.add(mode to btn)
            flavorRow.addView(btn)
        }
        campaignSub.addView(flavorRow)
        campaignSub.addView(TextView(this).apply {
            text = OverlayService.QUIT_NOTICE
            textSize = 13f
            setPadding(0, dp(8), 0, 0)
        })
        page.addView(campaignSub)
        paintCampaignUi()

        // 기록 탭 구성은 오버레이 패널과 같다: 감연 캠페인, (ON이면)
        // 오늘 기록·가림·최근 7일, 맨 아래 대화 기록(항상 보인다).
        val chatSection = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        recordChatSection = chatSection
        val chatCard = cardBox()
        chatCard.addView(cardTitle("대화 기록", LineIcon.CHAT))
        val chatText = mutedText("", 14f).apply { setPadding(0, dp(8), 0, 0) }
        recordChatText = chatText
        chatCard.addView(chatText)
        chatSection.addView(chatCard)

        val quitSection = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        recordQuitSection = quitSection
        page.addView(quitSection)

        // 오늘 개수 카드: 숫자가 주인공, 설명은 한두 줄만.
        val countCard = cardBox()
        countCard.gravity = Gravity.CENTER_HORIZONTAL
        countCard.addView(mutedText("오늘", 14f).apply { gravity = Gravity.CENTER })
        val countText = TextView(this).apply {
            textSize = 48f
            gravity = Gravity.CENTER
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(0xFF33302B.toInt())
        }
        recordCountText = countText
        countCard.addView(countText)
        val subText = mutedText("", 14f).apply { gravity = Gravity.CENTER }
        recordSubText = subText
        countCard.addView(subText)
        quitSection.addView(countCard)

        // +1/-1: 오버레이 미니 패널과 같은 규칙(+1은 피웠을 때,
        // -1은 잘못 누른 수정). 캠페인 OFF에서는 이 구역 자체가 숨는다.
        val plusRow = ChipFlowLayout(this)
        val plusBtn = Button(this).apply {
            text = "+1  피웠을 때"
            textSize = 18f
            setOnClickListener { onRecordPlus() }
        }
        stylePrimary(plusBtn)
        plusBtn.minHeight = dp(44)
        plusBtn.minimumHeight = dp(44)
        recordPlusBtn = plusBtn
        val minusBtn = Button(this).apply {
            text = "-1  잘못 눌렀을 때"
            textSize = 14f
            setOnClickListener { onRecordMinus() }
        }
        styleSoft(minusBtn)
        minusBtn.minHeight = dp(44)
        minusBtn.minimumHeight = dp(44)
        recordMinusBtn = minusBtn
        plusRow.addView(plusBtn)
        plusRow.addView(minusBtn)
        quitSection.addView(plusRow)

        // 가림 모드: 켜면 이 탭에서도 숫자를 숨긴다(+1/-1은 그대로).
        val coverCard = cardBox()
        coverCard.layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { setMargins(0, dp(12), 0, dp(12)) }
        val coverSwitch = Switch(this).apply {
            text = "가림 모드 (숫자 숨기기)"
            textSize = 15f
            isChecked = Prefs.coverMode(this@MainActivity)
            setOnCheckedChangeListener { _, v ->
                if (v == Prefs.coverMode(this@MainActivity)) return@setOnCheckedChangeListener
                Prefs.setCoverMode(this@MainActivity, v)
                refreshOverlay()
                paintRecord()
                paintHomeSummary()
                paintProfileHeader()
            }
        }
        recordCoverSwitch = coverSwitch
        coverCard.addView(coverSwitch)
        quitSection.addView(coverCard)

        // 최근 7일
        val recentCard = cardBox()
        recentCard.addView(cardTitle("최근 7일"))
        val recentText = mutedText("", 14f).apply { setPadding(0, dp(8), 0, 0) }
        recordRecentText = recentText
        recentCard.addView(recentText)
        quitSection.addView(recentCard)

        quitSection.addView(mutedText(OverlayService.QUIT_NOTICE, 12f))
        page.addView(chatSection)
    }

    private fun paintRecord() {
        val countText = recordCountText ?: return
        val mode = Prefs.quitMode(this)
        val messenger = mode == QuitMode.MESSENGER
        recordModeText?.text = when (mode) {
            QuitMode.REDUCE -> "감연 캠페인 · 줄이는 연습 중이에요"
            QuitMode.QUIT -> "감연 캠페인 · 끊는 중이에요"
            QuitMode.MESSENGER -> "친구와 나눈 한마디예요"
        }
        recordChatSection?.visibility = View.VISIBLE
        recordQuitSection?.visibility = if (messenger) View.GONE else View.VISIBLE
        val entries = Prefs.chatHistory(this).takeLast(50)
        recordChatText?.text = if (entries.isEmpty()) {
            "아직 대화가 없어요.\n내 캐릭터를 눌러 한마디를 보내 보세요."
        } else {
            val fmt = DateTimeFormatter.ofPattern("M/d HH:mm")
            entries.joinToString("\n") { e ->
                val whenText = Instant.ofEpochMilli(e.time)
                    .atZone(ZoneId.systemDefault()).format(fmt)
                val body = if (e.kind == "file") {
                    "[파일] " + (e.attachment?.fileName ?: e.text)
                } else e.text
                "$whenText  ${e.name}: $body"
            }
        }
        if (messenger) return
        recordCoverSwitch?.isChecked = Prefs.coverMode(this)
        val cover = Prefs.coverMode(this)
        val now = System.currentTimeMillis()
        val zone = ZoneId.systemDefault()
        val records = Prefs.quitRecords(this)
        val today = QuitDomain.todayCount(records, now, zone)

        recordPlusBtn?.apply {
            isEnabled = true
            alpha = 1f
        }
        recordMinusBtn?.apply {
            val enabled = (today ?: 0) > 0
            isEnabled = enabled
            alpha = if (enabled) 1f else 0.45f
        }

        when {
            cover -> {
                countText.text = "•••"
                recordSubText?.text = "가림 모드라 숫자를 숨겼어요.\n+1/-1은 그대로 눌러요."
                recordRecentText?.text = "가림 모드라 숨겼어요."
            }
            else -> {
                countText.text = today?.toString() ?: "—"
                val paceText = QuitDomain.paceRangeText(records, now, zone)
                val last = QuitDomain.lastPlusToday(records, now, zone)
                recordSubText?.text = when {
                    paceText != null && last != null ->
                        "$paceText\n${QuitDomain.sinceLastText(last, now)}"
                    paceText != null -> paceText
                    last != null -> QuitDomain.sinceLastText(last, now)
                    today == null -> "오늘 아직 기록이 없어요"
                    else -> "오늘은 아직 안 피웠어요"
                }
                val todayDate = LocalDate.now(zone)
                val lines = (0..6).map { offset ->
                    val date = todayDate.minusDays(offset.toLong())
                    val label = when (offset) {
                        0 -> "오늘"
                        1 -> "어제"
                        else -> "${date.monthValue}월 ${date.dayOfMonth}일"
                    }
                    val count = QuitDomain.countOn(records, date)
                    if (count == null) {
                        "$label  —"
                    } else {
                        val times = QuitDomain.timesOn(records, date)
                            .orEmpty().joinToString(" · ") { timeText(it) }
                        "$label  ${count}개비" +
                            if (times.isNotBlank()) "   $times" else ""
                    }
                }
                val average = QuitDomain.averageRecorded(records, now, zone)
                recordRecentText?.text = lines.joinToString("\n") +
                    (average?.let {
                        "\n\n기록한 날 평균 ${"%.1f".format(it)}개비"
                    } ?: "")
            }
        }
    }

    /** 기록 탭 +1: 오버레이와 같은 저장·연타 방지 규칙. */
    private fun onRecordPlus() {
        if (Prefs.quitMode(this) == QuitMode.MESSENGER) return
        val now = System.currentTimeMillis()
        if (now - lastPlusAtMain < QuitDomain.DEBOUNCE_MS) return
        lastPlusAtMain = now
        Prefs.setQuitRecords(
            this,
            QuitDomain.plus(Prefs.quitRecords(this), now, ZoneId.systemDefault()),
        )
        stageViews.firstOrNull()?.nod()
        homeMyChar?.nod()
        profileChar?.nod()
        refreshOverlay()
        paintRecord()
        paintHomeSummary()
        paintProfileHeader()
    }

    /** 기록 탭 -1: 오늘 가장 최근 +1 하나만 지운다(잘못 누른 수정). */
    private fun onRecordMinus() {
        if (Prefs.quitMode(this) == QuitMode.MESSENGER) return
        val now = System.currentTimeMillis()
        val records = Prefs.quitRecords(this)
        val today = QuitDomain.todayCount(records, now, ZoneId.systemDefault())
        if (today == null || today == 0) return
        if (now - lastMinusAtMain < QuitDomain.DEBOUNCE_MS) return
        lastMinusAtMain = now
        Prefs.setQuitRecords(
            this,
            QuitDomain.minus(records, now, ZoneId.systemDefault()),
        )
        stageViews.firstOrNull()?.tilt()
        homeMyChar?.tilt()
        profileChar?.tilt()
        refreshOverlay()
        paintRecord()
        paintHomeSummary()
        paintProfileHeader()
    }

    // ---------- 계정 · 그룹 ----------

    private fun paintAccountStatus() {
        val user = Auth.loadUser(this)
        accountStatusText?.text = if (user != null) {
            "${user.name} 님 로그인 중\n친구 캐릭터가 옆자리에 떠요."
        } else {
            "로그인 없이도 그대로 쓸 수 있어요. 실제 친구와 주고받으려면 로그인이 필요해요."
        }
        // 로그인 중이면 로그인 폼 대신 로그아웃만 보여준다.
        accountFormBox?.visibility = if (user == null) View.VISIBLE else View.GONE
        logoutBtn?.visibility = if (user == null) View.GONE else View.VISIBLE
        paintHomeSummary()
        paintProfileHeader()
        paintVariantButtonsMain()
        paintCustomSection()
    }

    /**
     * 내 캐릭터 종류·색(프리셋)을 서버에 동기화한다(로그인 중일 때만, 실패는 조용히).
     * 자체 캐릭터 적용 중에는 프리셋을 보내지 않는다(서버 적용이 지워진다).
     * 프리셋으로 돌아갈 때는 호출 전에 적용을 먼저 지운다.
     */
    private fun syncMyCharacter() {
        if (Auth.loadUser(this) == null) return
        if (Prefs.appliedCustom(this) != null) return
        Prefs.touchMyCharacterChanged(this)
        val variant = Prefs.myVariant(this)
        val color = Prefs.myBodyColor(this)
        Thread { runCatching { Auth.updateMyCharacter(this, variant, color) } }.start()
    }

    // ---------- 그룹 낙관적 업데이트 ----------
    // 클릭 즉시 currentGroups·캐시·오버레이에 반영하고 서버 응답을 기다리지
    // 않는다. 성공하면 재조회(refreshGroups) 없이 로컬 상태가 그대로 확정되고,
    // 실패하면 해당 변경만 되돌린다(그사이의 다른 변경은 건드리지 않는다).

    private fun isPendingGroup(group: MorakGroup): Boolean =
        group.id.startsWith(PENDING_GROUP_PREFIX)

    /** 로컬 그룹 목록을 확정 반영한다. 임시 그룹은 캐시에 저장하지 않는다. */
    private fun applyGroupsLocally(
        groups: List<MorakGroup>,
        syncOverlay: Boolean = true,
    ) {
        currentGroups = groups
        Prefs.saveGroupCache(this, groups.filterNot { isPendingGroup(it) })
        renderGroups()
        if (syncOverlay) refreshOverlay()
    }

    private fun updateGroupLocally(
        groupId: String,
        transform: (MorakGroup) -> MorakGroup,
    ) {
        applyGroupsLocally(
            currentGroups.map { if (it.id == groupId) transform(it) else it },
        )
    }

    private fun removeGroupLocally(groupId: String) {
        applyGroupsLocally(currentGroups.filterNot { it.id == groupId })
    }

    /** 삭제·나가기 실패 롤백: 원래 자리에 그룹을 되돌린다. */
    private fun restoreGroupLocally(group: MorakGroup, index: Int) {
        if (currentGroups.any { it.id == group.id }) return
        val restored = currentGroups.toMutableList()
        restored.add(index.coerceIn(0, restored.size), group)
        applyGroupsLocally(restored)
    }

    /** 생성·가입 성공 반영: 같은 id가 이미 있으면 교체, 없으면 뒤에 붙인다. */
    private fun upsertGroupLocally(group: MorakGroup) {
        applyGroupsLocally(
            if (currentGroups.any { it.id == group.id }) {
                currentGroups.map { if (it.id == group.id) group else it }
            } else {
                currentGroups + group
            },
        )
    }

    private fun myMemberSnapshot(me: Auth.User, role: String) = GroupMember(
        id = me.id,
        name = Prefs.myName(this),
        role = role,
        characterVariant = Prefs.myVariant(this),
        characterColor = Prefs.myBodyColor(this),
        presence = "online",
        activityShare = Prefs.shareActivity(this),
        customCharacter = Prefs.appliedCustom(this),
    )

    private fun buildGroupUi(root: LinearLayout) {
        val groupTitle = TextView(this).apply {
            text = "그룹"
            textSize = 18f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setPadding(0, dp(8), 0, dp(6))
        }
        root.addView(groupTitle)
        root.addView(TextView(this).apply {
            text = "그룹은 본인 포함 최대 ${GroupLogic.CAPACITY}명이에요(초대는 최대 ${GroupLogic.MAX_INVITEES}명). " +
                "오버레이에 표시할 그룹은 최대 ${GroupLogic.MAX_VISIBLE_GROUPS}개까지 켤 수 있고, " +
                "표시한 그룹 멤버가 실제 캐릭터로 옆자리에 떠요."
            textSize = 13f
            setTextColor(0xFF6F675E.toInt())
            setLineSpacing(0f, 1.4f)
        })
        val status = TextView(this).apply {
            textSize = 13f
            setTextColor(0xFF6D5A7E.toInt())
            setPadding(0, dp(16), 0, dp(12))
        }
        groupStatusText = status
        root.addView(status)
        val listBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(0, 0, 0, dp(4)) }
        }
        groupListBox = listBox
        root.addView(listBox)

        // 만들기: 입력칸과 버튼 사이에 간격을 두고 카드로 묶어 겹쳐 보이지 않게 한다.
        val createCard = cardBox().apply {
            setPadding(dp(14), dp(12), dp(14), dp(14))
            (layoutParams as LinearLayout.LayoutParams)
                .setMargins(0, dp(14), 0, dp(14))
        }
        createCard.addView(TextView(this).apply {
            text = "새 그룹 만들기"
            textSize = 15f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setPadding(0, 0, 0, dp(12))
        })
        val createRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val createEdit = EditText(this).apply {
            hint = "새 그룹 이름"
            setSingleLine(true)
            minHeight = dp(40)
        }
        createRow.addView(
            createEdit,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                .apply { setMargins(0, 0, dp(10), 0) },
        )
        val createBtn = Button(this).apply { text = "그룹 만들기" }
        stylePrimary(createBtn)
        createBtn.setOnClickListener {
            // 렉으로 여러 번 눌러도 요청은 한 번만 나간다.
            if (createGroupInFlight) return@setOnClickListener
            val me = Auth.loadUser(this@MainActivity)
            if (me == null) {
                toast("먼저 로그인해 주세요")
                return@setOnClickListener
            }
            val name = createEdit.text.toString().trim()
            if (name.isBlank()) {
                toast("그룹 이름을 입력해 주세요")
                return@setOnClickListener
            }
            // 클릭 즉시 잠그고 로딩을 보여준다. 완료·실패 모두 복구한다.
            createGroupInFlight = true
            createBtn.isEnabled = false
            createBtn.text = "만드는 중"
            createBtn.alpha = 0.55f
            createEdit.isEnabled = false
            fun restoreCreateBtn() {
                createGroupInFlight = false
                createBtn.isEnabled = true
                createBtn.text = "그룹 만들기"
                createBtn.alpha = 1f
                createEdit.isEnabled = true
            }
            // 같은 이름 재시도면 멱등키를 유지한다(서버 중복 생성 방지).
            val requestId = if (pendingCreateName == name) {
                pendingCreateRequestId
                    ?: java.util.UUID.randomUUID().toString()
            } else {
                java.util.UUID.randomUUID().toString()
            }
            pendingCreateName = name
            pendingCreateRequestId = requestId
            // 응답 전 임시 그룹을 즉시 보여준다. 표시 기본값은 서버와 같은
            // 규칙(표시 2개 미만일 때만 켜짐)으로 맞추고, 성공하면 서버
            // 그룹으로 교체한다. 임시 그룹은 캐시·오버레이에 넣지 않는다.
            val tempId = PENDING_GROUP_PREFIX + requestId
            val tempGroup = MorakGroup(
                id = tempId,
                name = name,
                ownerId = me.id,
                role = "owner",
                memberCount = 1,
                capacity = GroupLogic.CAPACITY,
                visible = GroupLogic.visibleCount(currentGroups) <
                    GroupLogic.MAX_VISIBLE_GROUPS,
                inviteExpiresAt = null,
                members = listOf(myMemberSnapshot(me, "owner")),
            )
            pendingGroupIds.add(tempId)
            applyGroupsLocally(currentGroups + tempGroup, syncOverlay = false)
            groupAsync(
                { Auth.createGroup(this@MainActivity, name, requestId) },
                onError = {
                    restoreCreateBtn()
                    pendingGroupIds.remove(tempId)
                    removeGroupLocally(tempId)
                },
            ) { (group, code) ->
                restoreCreateBtn()
                pendingGroupIds.remove(tempId)
                pendingCreateName = null
                pendingCreateRequestId = null
                createEdit.text.clear()
                toast("그룹을 만들었어요")
                if (group != null) {
                    // 임시 그룹을 서버 그룹으로 교체하고 재조회 없이 확정한다.
                    applyGroupsLocally(
                        currentGroups
                            .map { if (it.id == tempId) group else it }
                            .distinctBy { it.id },
                    )
                    if (currentGroups.none { it.id == group.id }) {
                        upsertGroupLocally(group)
                    }
                } else {
                    // 응답에 그룹이 없으면(파싱 실패 등) 목록을 다시 맞춘다.
                    removeGroupLocally(tempId)
                    refreshGroups()
                }
                if (code != null) {
                    showInviteCode(group?.name ?: name, code)
                }
            }
        }
        createRow.addView(createBtn)
        createCard.addView(createRow)
        root.addView(createCard)

        // 그룹코드로 가입
        val joinCard = cardBox().apply {
            setPadding(dp(14), dp(12), dp(14), dp(14))
            (layoutParams as LinearLayout.LayoutParams)
                .setMargins(0, 0, 0, dp(14))
        }
        joinCard.addView(TextView(this).apply {
            text = "그룹코드로 가입"
            textSize = 15f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setPadding(0, 0, 0, dp(12))
        })
        val joinRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val joinEdit = EditText(this).apply {
            hint = "그룹코드"
            setSingleLine(true)
            minHeight = dp(40)
        }
        joinRow.addView(
            joinEdit,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                .apply { setMargins(0, 0, dp(10), 0) },
        )
        val joinBtn = Button(this).apply { text = "코드로 가입" }
        styleSoft(joinBtn)
        joinBtn.setOnClickListener {
            if (joinGroupInFlight) return@setOnClickListener
            if (Auth.loadUser(this@MainActivity) == null) {
                toast("먼저 로그인해 주세요")
                return@setOnClickListener
            }
            val code = joinEdit.text.toString().trim()
            if (code.isBlank()) {
                toast("그룹코드를 입력해 주세요")
                return@setOnClickListener
            }
            joinGroupInFlight = true
            joinBtn.isEnabled = false
            joinBtn.text = "가입 중"
            joinBtn.alpha = 0.55f
            joinEdit.isEnabled = false
            fun restoreJoinBtn() {
                joinGroupInFlight = false
                joinBtn.isEnabled = true
                joinBtn.text = "코드로 가입"
                joinBtn.alpha = 1f
                joinEdit.isEnabled = true
            }
            groupAsync(
                { Auth.joinGroup(this@MainActivity, code) },
                onError = { restoreJoinBtn() },
            ) { group ->
                restoreJoinBtn()
                joinEdit.text.clear()
                toast(
                    if (group != null) "\"${group.name}\" 그룹에 가입했어요"
                    else "그룹에 가입했어요",
                )
                // 가입한 그룹을 로컬에 바로 넣고 재조회하지 않는다.
                if (group != null) upsertGroupLocally(group) else refreshGroups()
            }
        }
        joinRow.addView(joinBtn)
        joinCard.addView(joinRow)
        root.addView(joinCard)
        val refreshBtn = Button(this).apply {
            text = "그룹 목록 새로고침"
            setOnClickListener { refreshGroups() }
        }
        styleSoft(refreshBtn)
        refreshBtn.layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { setMargins(0, dp(4), 0, dp(8)) }
        root.addView(refreshBtn)
        renderGroups()
        refreshGroups()
    }

    /** 그룹 작업 공통 실행: 백그라운드 스레드 + 오류 토스트. */
    private fun <T> groupAsync(
        action: () -> T,
        onError: (() -> Unit)? = null,
        onDone: (T) -> Unit,
    ) {
        Thread {
            try {
                val result = action()
                runOnUiThread { if (!destroyed) onDone(result) }
            } catch (e: Auth.ApiException) {
                runOnUiThread {
                    if (!destroyed) {
                        toast(Auth.errorMessage(e.code))
                        onError?.invoke()
                        // 409(표시 제한 등)면 서버 상태로 목록을 다시 맞춘다.
                        if (e.status == 409) refreshGroups()
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    if (!destroyed) {
                        toast("네트워크 문제가 생겼어요")
                        onError?.invoke()
                    }
                }
            }
        }.start()
    }

    /** 서버에서 그룹 목록을 받아 캐시에 저장하고 화면·오버레이에 반영한다. */
    private fun refreshGroups() {
        if (Auth.loadUser(this) == null) {
            currentGroups = emptyList()
            renderGroups()
            return
        }
        // 오프라인이어도 마지막 상태는 보여준다.
        if (currentGroups.isEmpty()) {
            currentGroups = Prefs.groupCache(this)
            renderGroups()
        }
        groupStatusText?.text = "그룹 목록을 불러오는 중"
        Thread {
            try {
                val groups = Auth.groups(this)
                Prefs.saveGroupCache(this, groups)
                // 서버 닉네임·활동 공유를 로컬에 맞춘다(못 보낸 변경은 유지).
                val meId = Auth.loadUser(this)?.id
                val meMember = groups.flatMap { it.members }
                    .firstOrNull { it.id == meId }
                if (meMember != null) {
                    if (!Prefs.profileSyncDirty(this)) {
                        NicknameLogic.validate(meMember.name).name?.let {
                            Prefs.setMyName(this, it)
                            Auth.updateSavedUserName(this, it)
                        }
                    }
                    if (!Prefs.activitySyncDirty(this)) {
                        // 공유 여부만 맞춘다. 서버 활동 문구는 자동 감지
                        // 결과일 수 있어 수동 문구로 받아오지 않는다.
                        Prefs.setShareActivity(this, meMember.activityShare)
                        // 세부 허용은 실효값(상위+눈)이라 상위가 켜진
                        // 경우에만 눈 선호로 받아온다.
                        if (meMember.activityShare) {
                            Prefs.setShareActivityDetail(
                                this, meMember.activityDetailShare,
                            )
                        }
                    }
                }
                runOnUiThread {
                    if (!destroyed) {
                        // 낙관적 업데이트가 진행 중이면 그 변경을 서버
                        // 목록이 되돌리지 않게 로컬 상태를 유지한다.
                        // (삭제·나가기 중이면 서버에 있어도 숨기고,
                        //  생성 중 임시 그룹은 실제 그룹이 올 때까지 남긴다.)
                        val local = currentGroups
                        val merged = groups.mapNotNull { server ->
                            when {
                                server.id in pendingGroupIds &&
                                    local.none { it.id == server.id } -> null
                                server.id in pendingGroupIds ->
                                    local.first { it.id == server.id }
                                else -> server
                            }
                        } + local.filter { temp ->
                            isPendingGroup(temp) && groups.none {
                                it.name == temp.name && it.ownerId == temp.ownerId
                            }
                        }
                        currentGroups = merged
                        Prefs.saveGroupCache(
                            this,
                            merged.filterNot { isPendingGroup(it) },
                        )
                        renderGroups()
                        paintActivityShare()
                        paintHomeSummary()
                        refreshOverlay()
                    }
                }
            } catch (e: Auth.ApiException) {
                runOnUiThread {
                    if (!destroyed) {
                        groupStatusText?.text = Auth.errorMessage(e.code)
                        renderGroups()
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    if (!destroyed) {
                        groupStatusText?.text =
                            "네트워크 문제로 최신 목록을 받지 못했어요. 마지막 상태를 보여줘요."
                        renderGroups()
                    }
                }
            }
        }.start()
    }

    private fun renderGroups() {
        val box = groupListBox ?: return
        box.removeAllViews()
        val me = Auth.loadUser(this)
        if (me == null) {
            groupStatusText?.text = "로그인하면 그룹을 만들고 친구 캐릭터를 띄울 수 있어요."
            paintHomeSummary()
            return
        }
        val visible = GroupLogic.visibleCount(currentGroups)
        groupStatusText?.text = if (currentGroups.isEmpty()) {
            "아직 그룹이 없어요. 그룹을 만들거나 그룹코드로 가입해 보세요."
        } else {
            "그룹 ${currentGroups.size}개 · 표시 중 $visible/${GroupLogic.MAX_VISIBLE_GROUPS}개"
        }
        currentGroups.forEach { group -> box.addView(groupCard(group, me.id)) }
        softenTree(box)
        paintHomeSummary()
    }

    private fun groupCard(group: MorakGroup, myId: String): LinearLayout {
        val isOwner = group.isOwner || group.ownerId == myId
        val pending = group.id in pendingGroupIds
        val temp = isPendingGroup(group)
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(12), dp(14), dp(12))
            with(UiTheme) { asCard(UiTheme.CARD) }
            if (temp) alpha = 0.75f
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(0, 0, 0, dp(14)) }
        }
        // 카드에는 이름·인원·멤버·표시 토글만 둔다. 재발급/폐기/이름변경/
        // 나가기/삭제/내보내기는 오른쪽 위 더보기 메뉴 안에 넣는다.
        val headerRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        headerRow.addView(
            TextView(this).apply {
                text = group.name + if (isOwner) " (방장)" else ""
                textSize = 16f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                setPadding(0, 0, dp(12), 0)
                setLineSpacing(0f, 1.3f)
            },
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        headerRow.addView(
            LineIconView(this, LineIcon.MORE, 0xFF6F675E.toInt()).apply {
                contentDescription = "\"${group.name}\" 그룹 메뉴"
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
                background = with(UiTheme) {
                    pillBg(UiTheme.UNSELECTED, UiTheme.UNSELECTED_BORDER)
                }
                elevation = dp(1).toFloat()
                setPadding(dp(9), dp(9), dp(9), dp(9))
                isClickable = true
                isFocusable = true
                isEnabled = !pending
                alpha = if (pending) 0.4f else 1f
                setOnClickListener { showGroupMenu(group, myId, isOwner) }
            },
            LinearLayout.LayoutParams(dp(40), dp(40))
                .apply { setMargins(dp(8), 0, 0, 0) },
        )
        card.addView(headerRow)
        card.addView(TextView(this).apply {
            val capacity = if (group.capacity > 0) group.capacity else GroupLogic.CAPACITY
            val expiry = GroupLogic.inviteExpiryLabel(group.inviteExpiresAt)
            text = if (temp) {
                "만드는 중"
            } else {
                "${group.memberCount}/${capacity}명" +
                    (expiry?.let { " · 그룹코드 $it" } ?: "")
            }
            textSize = 13f
            setTextColor(0xFF6F675E.toInt())
            setPadding(0, dp(6), 0, 0)
        })
        // 멤버 목록: 각 멤버의 픽셀 캐릭터+닉네임(나/방장)+상태를 행으로 보여준다.
        if (group.members.isNotEmpty()) {
            val memberBox = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(0, dp(6), 0, dp(2))
            }
            group.members.forEach { member ->
                memberBox.addView(with(UiTheme) { memberRow(member, myId) })
            }
            card.addView(memberBox)
        }
        card.addView(View(this).apply {
            setBackgroundColor(UiTheme.UNSELECTED_BORDER)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(1),
            ).apply { setMargins(0, dp(10), 0, dp(4)) }
        })
        // 표시 온/오프 (최대 2개). 클릭 즉시 반영하고 실패하면 되돌린다.
        val visibleSwitch = Switch(this).apply {
            text = "오버레이에 표시 (최대 ${GroupLogic.MAX_VISIBLE_GROUPS}개)"
            textSize = 14f
            isChecked = group.visible
            isEnabled = !pending
            minHeight = dp(40)
            setPadding(0, dp(4), 0, dp(2))
        }
        visibleSwitch.setOnCheckedChangeListener { _, want ->
            if (want == group.visible) return@setOnCheckedChangeListener
            if (group.id in pendingGroupIds) {
                visibleSwitch.isChecked = group.visible
                return@setOnCheckedChangeListener
            }
            if (want && !GroupLogic.canTurnOn(currentGroups, group.id)) {
                visibleSwitch.isChecked = false
                toast(
                    "표시 그룹은 최대 ${GroupLogic.MAX_VISIBLE_GROUPS}개까지예요. " +
                        "다른 그룹 표시를 먼저 꺼 주세요.",
                )
                return@setOnCheckedChangeListener
            }
            pendingGroupIds.add(group.id)
            updateGroupLocally(group.id) { it.copy(visible = want) }
            groupAsync(
                { Auth.setGroupVisibility(this@MainActivity, group.id, want) },
                onError = {
                    pendingGroupIds.remove(group.id)
                    updateGroupLocally(group.id) {
                        if (it.visible == want) it.copy(visible = !want) else it
                    }
                },
            ) {
                pendingGroupIds.remove(group.id)
                toast(if (want) "\"${group.name}\" 멤버를 표시해요" else "\"${group.name}\" 표시를 껐어요")
                // 재조회 없이 캐시·오버레이만 확정한다.
                applyGroupsLocally(currentGroups)
            }
        }
        card.addView(visibleSwitch)

        return card
    }

    /**
     * 그룹 카드 더보기 메뉴. 카드에 큰 버튼을 쌓지 않고 액션을 여기 모은다.
     * 그룹코드는 저장하지 않으므로 복사·공유는 재발급 직후 화면에서 한다.
     * 모든 액션은 낙관적으로 먼저 반영하고 실패하면 되돌린다.
     */
    private fun showGroupMenu(group: MorakGroup, myId: String, isOwner: Boolean) {
        if (group.id in pendingGroupIds) {
            toast("처리 중이에요. 잠시만 기다려 주세요")
            return
        }
        val items = mutableListOf<Pair<String, () -> Unit>>()
        if (isOwner) {
            items.add("그룹코드 재발급·공유" to {
                pendingGroupIds.add(group.id)
                renderGroups()
                groupAsync(
                    { Auth.rotateInvite(this@MainActivity, group.id) },
                    onError = {
                        pendingGroupIds.remove(group.id)
                        renderGroups()
                    },
                ) { code ->
                    pendingGroupIds.remove(group.id)
                    if (code != null) {
                        // 서버 코드 유효기간은 발급 후 7일이다. 만료 표시는
                        // 로컬로 맞추고 다음 새로고침에서 서버 값으로 확정된다.
                        updateGroupLocally(group.id) {
                            it.copy(
                                inviteExpiresAt = (
                                    System.currentTimeMillis() +
                                        7L * 24 * 3600 * 1000
                                    ).toString(),
                            )
                        }
                        showInviteCode(group.name, code)
                    } else {
                        renderGroups()
                        toast("그룹코드를 받지 못했어요")
                    }
                }
            })
            items.add("그룹코드 폐기" to {
                confirmDialog(
                    "그룹코드를 폐기할까요?",
                    "기존 코드로는 더 이상 가입할 수 없어요.",
                ) {
                    pendingGroupIds.add(group.id)
                    updateGroupLocally(group.id) {
                        it.copy(inviteExpiresAt = null)
                    }
                    groupAsync(
                        { Auth.revokeInvite(this@MainActivity, group.id) },
                        onError = {
                            pendingGroupIds.remove(group.id)
                            updateGroupLocally(group.id) {
                                it.copy(inviteExpiresAt = group.inviteExpiresAt)
                            }
                        },
                    ) {
                        pendingGroupIds.remove(group.id)
                        toast("그룹코드를 폐기했어요")
                        applyGroupsLocally(currentGroups)
                    }
                }
            })
            items.add("이름 변경" to { renameGroupDialog(group) })
            group.members.filter { it.id != myId }.forEach { member ->
                items.add("${member.name} 님 내보내기" to {
                    confirmDialog(
                        "${member.name} 님을 내보낼까요?",
                        "\"${group.name}\" 그룹에서 나가게 돼요.",
                    ) {
                        val memberIndex = group.members.indexOfFirst {
                            it.id == member.id
                        }
                        pendingGroupIds.add(group.id)
                        updateGroupLocally(group.id) {
                            it.copy(
                                members = it.members.filterNot { m ->
                                    m.id == member.id
                                },
                                memberCount = (it.memberCount - 1)
                                    .coerceAtLeast(1),
                            )
                        }
                        groupAsync(
                            {
                                Auth.removeGroupMember(
                                    this@MainActivity, group.id, member.id,
                                )
                            },
                            onError = {
                                pendingGroupIds.remove(group.id)
                                updateGroupLocally(group.id) { current ->
                                    if (current.members.any { it.id == member.id }) {
                                        current
                                    } else {
                                        val members =
                                            current.members.toMutableList()
                                        members.add(
                                            memberIndex.coerceIn(0, members.size),
                                            member,
                                        )
                                        current.copy(
                                            members = members,
                                            memberCount = current.memberCount + 1,
                                        )
                                    }
                                }
                            },
                        ) {
                            pendingGroupIds.remove(group.id)
                            toast("${member.name} 님을 내보냈어요")
                            applyGroupsLocally(currentGroups)
                        }
                    }
                })
            }
        }
        items.add("그룹 나가기" to {
            confirmDialog(
                "\"${group.name}\" 그룹에서 나갈까요?",
                if (isOwner) {
                    "방장이 나가면 그룹이 어떻게 되는지 서버 정책에 따라 달라요."
                } else {
                    "다시 들어오려면 그룹코드가 필요해요."
                },
            ) {
                val index = currentGroups.indexOfFirst { it.id == group.id }
                pendingGroupIds.add(group.id)
                removeGroupLocally(group.id)
                groupAsync(
                    { Auth.leaveGroup(this@MainActivity, group.id) },
                    onError = {
                        pendingGroupIds.remove(group.id)
                        restoreGroupLocally(group, index)
                    },
                ) {
                    pendingGroupIds.remove(group.id)
                    toast("그룹에서 나갔어요")
                    applyGroupsLocally(currentGroups)
                }
            }
        })
        if (isOwner) {
            items.add("그룹 삭제" to {
                confirmDialog(
                    "\"${group.name}\" 그룹을 삭제할까요?",
                    "멤버 전원이 그룹에서 나가게 되고 되돌릴 수 없어요.",
                ) {
                    val index = currentGroups.indexOfFirst { it.id == group.id }
                    pendingGroupIds.add(group.id)
                    removeGroupLocally(group.id)
                    groupAsync(
                        { Auth.deleteGroup(this@MainActivity, group.id) },
                        onError = {
                            pendingGroupIds.remove(group.id)
                            restoreGroupLocally(group, index)
                        },
                    ) {
                        pendingGroupIds.remove(group.id)
                        toast("그룹을 삭제했어요")
                        applyGroupsLocally(currentGroups)
                    }
                }
            })
        }
        // 기본 목록 항목은 한 줄 … 처리라 긴 닉네임이 잘린다.
        // 줄바꿈되는 항목 뷰를 쓰는 어댑터로 바꾼다.
        val menuAdapter = object : android.widget.ArrayAdapter<String>(
            this,
            android.R.layout.simple_list_item_1,
            items.map { it.first },
        ) {
            override fun getView(
                position: Int,
                convertView: View?,
                parent: android.view.ViewGroup,
            ): View {
                val row = super.getView(position, convertView, parent)
                (row as? TextView)?.apply {
                    setSingleLine(false)
                    ellipsize = null
                    breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
                }
                return row
            }
        }
        android.app.AlertDialog.Builder(this)
            .setTitle(group.name)
            .setAdapter(menuAdapter) { _, which ->
                items[which].second()
            }
            .setNegativeButton("닫기", null)
            .show().also { wrapDialogTitle(it) }
    }

    /** 긴 그룹명·닉네임이 다이얼로그 제목에서 …로 잘리지 않게 줄바꿈한다. */
    private fun wrapDialogTitle(dialog: android.app.AlertDialog) {
        dialog.findViewById<TextView>(android.R.id.title)?.apply {
            setSingleLine(false)
            ellipsize = null
            breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
        }
        dialog.findViewById<TextView>(android.R.id.message)?.apply {
            setSingleLine(false)
            ellipsize = null
            breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
        }
    }

    private fun confirmDialog(title: String, message: String, action: () -> Unit) {
        android.app.AlertDialog.Builder(this)
            .setTitle(title)
            .setMessage(message)
            .setPositiveButton("확인") { _, _ -> action() }
            .setNegativeButton("취소", null)
            .show().also { wrapDialogTitle(it) }
    }

    private fun renameGroupDialog(group: MorakGroup) {
        val edit = EditText(this).apply {
            setText(group.name)
            styleInput(this)
            setSingleLine(true)
            setSelection(text.length)
        }
        android.app.AlertDialog.Builder(this)
            .setTitle("그룹 이름 변경")
            .setView(edit)
            .setPositiveButton("변경") { _, _ ->
                val name = edit.text.toString().trim()
                if (name.isBlank()) {
                    toast("그룹 이름을 입력해 주세요")
                    return@setPositiveButton
                }
                if (name == group.name) return@setPositiveButton
                // 클릭 즉시 새 이름을 보여주고 실패하면 옛 이름으로 되돌린다.
                pendingGroupIds.add(group.id)
                updateGroupLocally(group.id) { it.copy(name = name) }
                groupAsync(
                    { Auth.renameGroup(this@MainActivity, group.id, name) },
                    onError = {
                        pendingGroupIds.remove(group.id)
                        updateGroupLocally(group.id) {
                            if (it.name == name) it.copy(name = group.name) else it
                        }
                    },
                ) {
                    pendingGroupIds.remove(group.id)
                    toast("이름을 바꿨어요")
                    applyGroupsLocally(currentGroups)
                }
            }
            .setNegativeButton("취소", null)
            .show().also { wrapDialogTitle(it) }
    }

    /** 생성·재발급 직후에만 그룹코드를 보여준다(저장하지 않음). */
    private fun showInviteCode(groupName: String, code: String) {
        android.app.AlertDialog.Builder(this)
            .setTitle("\"$groupName\" 그룹코드")
            .setMessage(
                "$code\n\n그룹은 본인 포함 최대 ${GroupLogic.CAPACITY}명이라 " +
                    "최대 ${GroupLogic.MAX_INVITEES}명까지 초대할 수 있어요. 이 코드는 지금만 보여요.",
            )
            .setPositiveButton("공유") { _, _ ->
                val intent = Intent(Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    putExtra(
                        Intent.EXTRA_TEXT,
                        "UnM \"$groupName\" 그룹코드: $code",
                    )
                }
                startActivity(Intent.createChooser(intent, "그룹코드 공유"))
            }
            .setNeutralButton("복사") { _, _ ->
                val clip = android.content.ClipData.newPlainText(
                    "UnM 그룹코드", code,
                )
                getSystemService(android.content.ClipboardManager::class.java)
                    .setPrimaryClip(clip)
                toast("그룹코드를 복사했어요")
            }
            .setNegativeButton("닫기", null)
            .show().also { wrapDialogTitle(it) }
    }

    /** 오버레이가 떠 있으면 이름·캐릭터·크기 변경을 바로 반영한다. */
    private fun refreshOverlay() {
        if (!OverlayService.isRunning) return
        runCatching {
            startService(
                Intent(this, OverlayService::class.java)
                    .setAction(OverlayService.ACTION_REFRESH),
            )
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQUEST_CHARACTER) {
            // 에디터·공유 화면에서 적용이 바뀌었을 수 있다.
            paintVariantButtonsMain()
            paintCustomSection()
            paintHomeSummary()
            paintProfileHeader()
            refreshOverlay()
        }
    }

    override fun onResume() {
        super.onResume()
        // 하단 탭바가 있는 화면이라 오버레이 캐릭터 띠를 탭바 위로 올린다.
        OverlayService.mainActivityVisible = true
        OverlayService.mainActivityVisibilityListener?.invoke()
        activitySeenAt = System.currentTimeMillis()
        val granted = Settings.canDrawOverlays(this)
        permissionPreviewCard?.visibility =
            if (granted) View.GONE else View.VISIBLE
        paintCampaignUi()
        paintHomeSummary()
        paintProfileHeader()
        paintCharacterTab()
        paintEmojiButtonsMain()
        paintRecord()
        // 사용정보 접근 설정에서 돌아왔을 수 있어 안내·버튼을 다시 그린다.
        paintActivityShare()
        if (Prefs.shareActivity(this)) refreshOverlay()
        statusText.text = if (granted)
            "권한이 허용돼 있어요. \"캐릭터 띄우기\"를 누르세요."
        else
            "아직 권한이 없어요. 미리보기를 보고 아래 버튼으로 허용해 주세요."
        inAppStageNote?.text = if (granted) {
            "오버레이가 켜지면 캐릭터가 화면 가장자리로 나가요. " +
                "여기서도 눌러서 반응을 볼 수 있어요."
        } else {
            "권한이 없어도 여기서 캐릭터를 볼 수 있어요. " +
                "캐릭터를 눌러 보세요. 권한을 허용하면 화면 가장자리에 상주해요."
        }
    }

    override fun onPause() {
        // 다른 앱으로 나가면 캐릭터 띠를 원래 하단 가장자리로 되돌린다.
        OverlayService.mainActivityVisible = false
        OverlayService.mainActivityVisibilityListener?.invoke()
        super.onPause()
    }

    private fun requestOverlayPermission() {
        if (Settings.canDrawOverlays(this)) {
            toast("이미 허용돼 있어요")
            return
        }
        val intent = Intent(
            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
            Uri.parse("package:$packageName"),
        )
        startActivity(intent)
    }

    private fun startOverlay() {
        if (!Settings.canDrawOverlays(this)) {
            toast("먼저 \"다른 앱 위에 표시\" 권한을 허용해 주세요")
            requestOverlayPermission()
            return
        }
        if (Build.VERSION.SDK_INT >= 33) {
            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 1)
        }
        val intent = Intent(this, OverlayService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(intent)
        else startService(intent)
        toast("캐릭터가 떴어요. 홈으로 나가 보세요")
    }

    private fun toast(msg: String) = Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    companion object {
        /** 오버레이 설정의 그룹 카드에서 그룹 탭으로 바로 이동할 때 쓴다. */
        const val EXTRA_OPEN_GROUP = "openGroup"
        private const val STATE_TAB = "stateTab5"
        private const val TAB_HOME = 0
        private const val TAB_GROUP = 1
        private const val TAB_CHARACTER = 2
        private const val TAB_RECORD = 3
        private const val TAB_PROFILE = 4
        private const val TAG_STYLED = "morakStyled"
        /** 도트 에디터·캐릭터 공유 화면 요청 코드. */
        private const val REQUEST_CHARACTER = 42
        /** 생성 응답 전 임시 그룹 id 접두사. 캐시·서버에는 저장하지 않는다. */
        private const val PENDING_GROUP_PREFIX = "__pending_group__"
    }
}
