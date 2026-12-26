package com.morakmorak.overlay

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.drawable.GradientDrawable
import android.text.Layout
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.Switch
import android.widget.TextView

/**
 * MainActivity에서 분리한 카드/칩 스타일·행·슬라이더 헬퍼.
 * 액티비티 상태에 의존하지 않고 Context만 쓰는 것만 옮겼다
 * (동작 변경 없음, 호출부는 그대로). dp()는 OverlayViews.kt의
 * Context.dp 확장을 쓴다.
 */

/** 이미 스타일을 준 뷰 표시. softenTree가 다시 건드리지 않는다. */
internal const val TAG_STYLED = "morakStyled"

// ---------- 부드러운 카드/칩 스타일 ----------
// 버튼은 핵심 액션에만 진한 알약으로, 나머지는 옅은 칩·탭 가능한 행으로
// 둔다. 위계는 UiTheme대로 명도차+테두리+그림자로 만든다.

internal fun Context.pillBg(color: Int): GradientDrawable = GradientDrawable().apply {
    cornerRadius = dp(999).toFloat()
    setColor(color)
}

/** 핵심 액션 버튼: 진한 보라 알약. */
internal fun Context.stylePrimary(btn: Button): Button = btn.apply {
    tag = TAG_STYLED
    background = with(UiTheme) { pillShadowBg(UiTheme.PRIMARY, UiTheme.PRIMARY_BORDER, shadowDp = 3) }
    setTextColor(UiTheme.ON_SELECTED)
    setTypeface(typeface, android.graphics.Typeface.BOLD)
    isAllCaps = false
    stateListAnimator = null
    elevation = 0f
    minHeight = dp(48)
    minimumHeight = dp(48)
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
internal fun Context.styleSoft(btn: Button): Button = btn.apply {
    tag = TAG_STYLED
    background = with(UiTheme) { pillShadowBg(UiTheme.SOFT, UiTheme.SOFT_BORDER, shadowDp = 2) }
    setTextColor(UiTheme.ACCENT)
    isAllCaps = false
    stateListAnimator = null
    elevation = 0f
    minHeight = dp(48)
    minimumHeight = dp(48)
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
internal fun Context.styleChip(btn: Button, selected: Boolean): Button = btn.apply {
    tag = TAG_STYLED
    background = with(UiTheme) {
        if (selected) {
            pillShadowBg(UiTheme.SELECTED, UiTheme.SELECTED_BORDER, shadowDp = 3)
        } else {
            pillShadowBg(UiTheme.UNSELECTED, UiTheme.UNSELECTED_BORDER, shadowDp = 2)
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
    elevation = 0f
    minHeight = dp(48)
    minimumHeight = dp(48)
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
internal fun Context.styleInput(edit: EditText): EditText = edit.apply {
    background = with(UiTheme) {
        shadowBg(UiTheme.INPUT_BG, UiTheme.INPUT_BORDER, 14, 1, 2)
    }
    elevation = 0f
    setPadding(dp(12), dp(7), dp(12), dp(7))
    minHeight = dp(48)
    minWidth = 0
    textSize = 15f
    setTextColor(UiTheme.TEXT)
    setHintTextColor(UiTheme.MUTED)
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
internal fun Context.softenTree(view: View) {
    // clip은 어디서도 풀지 않는다(UiTheme.fixShadowClip).
    // 그림자는 배경 안쪽에 있어 끊기지 않는다.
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
            view.setTextColor(UiTheme.TEXT)
            // 긴 라벨(조용히 모드 등)이 스위치 옆에서 잘리지 않게 줄바꿈.
            view.setSingleLine(false)
            view.ellipsize = null
            view.breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
            if (view.minHeight < dp(48)) view.minHeight = dp(48)
            val checked = intArrayOf(android.R.attr.state_checked)
            val unchecked = intArrayOf()
            view.thumbTintList = ColorStateList(
                arrayOf(checked, unchecked),
                intArrayOf(UiTheme.SELECTED, UiTheme.SWITCH_THUMB_OFF),
            )
            view.trackTintList = ColorStateList(
                arrayOf(checked, unchecked),
                intArrayOf(UiTheme.SWITCH_TRACK_ON, UiTheme.SWITCH_TRACK_OFF),
            )
        }
        is CheckBox -> {
            // 터치 영역 48dp: 라벨 포함 행 높이를 최소 48dp로 맞춘다.
            if (view.minHeight < dp(48)) view.minHeight = dp(48)
            view.setSingleLine(false)
            view.ellipsize = null
            view.breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
        }
        // 제목·설명·이름 등 표시 텍스트는 … 없이 전부 줄바꿈으로 보인다.
        // (긴 닉네임·그룹명·상태 메시지도 요소 밖으로 나가지 않는다.)
        is TextView -> {
            view.setSingleLine(false)
            view.ellipsize = null
            view.breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
        }
        is SeekBar -> {
            // 터치 영역 48dp: 슬라이더 잡는 높이를 최소 48dp로 맞춘다.
            if (view.minHeight < dp(48)) view.minHeight = dp(48)
            view.progressTintList =
                ColorStateList.valueOf(UiTheme.ACCENT)
            view.thumbTintList =
                ColorStateList.valueOf(UiTheme.ACCENT)
        }
    }
    if (view is android.view.ViewGroup) {
        for (i in 0 until view.childCount) softenTree(view.getChildAt(i))
    }
}

/** 둥근 카드: 배경과 구분되게 테두리+그림자를 준다. */
internal fun Context.cardBox(fill: Int = UiTheme.CARD): LinearLayout =
    LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(14), dp(10), dp(14), dp(10))
        with(UiTheme) { asCard(fill) }
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { setMargins(0, 0, 0, dp(10)) }
    }

internal fun Context.cardTitle(text: String, icon: LineIcon? = null): View {
    val title = TextView(this).apply {
        this.text = text
        textSize = 16f
        setTypeface(typeface, android.graphics.Typeface.BOLD)
        setTextColor(UiTheme.TEXT)
    }
    if (icon == null) return title
    return LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        addView(
            LineIconView(this@cardTitle, icon, UiTheme.ACCENT),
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

internal fun Context.mutedText(text: String, size: Float = 13f): TextView =
    TextView(this).apply {
        this.text = text
        textSize = size
        setTextColor(UiTheme.MUTED)
    }

internal fun Context.chevronIcon(): LineIconView =
    LineIconView(this, LineIcon.CHEVRON_RIGHT, UiTheme.MUTED).apply {
        layoutParams = LinearLayout.LayoutParams(dp(22), dp(22)).apply {
            setMargins(dp(8), 0, 0, 0)
        }
    }

/** 탭 가능한 행 카드: 제목·설명 + 오른쪽 꺾쇠. 버튼 대신 쓴다. */
internal fun Context.rowAction(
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
        setTextColor(UiTheme.TEXT)
    })
    if (sub != null) col.addView(mutedText(sub))
    if (icon != null) row.addView(
        LineIconView(this, icon, UiTheme.ACCENT),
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

/** 탭 안 구역 제목. 오버레이 패널 label과 같은 위계로 둔다. */
internal fun Context.sectionTitle(text: String): TextView = TextView(this).apply {
    this.text = text
    textSize = 15f
    setTypeface(typeface, android.graphics.Typeface.BOLD)
    setTextColor(UiTheme.TEXT)
    setPadding(0, dp(16), 0, dp(4))
}

/** 제목 + 값 + 슬라이더 한 묶음(오버레이 sliderRow와 같은 모양). */
internal fun Context.pctSlider(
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
            setTextColor(UiTheme.TEXT)
            setPadding(0, dp(8), 0, dp(4))
        },
        LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
    )
    val valueText = TextView(this).apply {
        text = format(value)
        textSize = 13f
        gravity = Gravity.END
        setTextColor(UiTheme.MUTED)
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

/**
 * 첫 사용자 안내: 그룹이 없을 때 그룹코드를 친구에게 보내기까지의
 * 3단계. 앱 그룹 탭과 오버레이 그룹 패널이 같은 문구를 쓴다.
 */
internal fun Context.groupStartGuide(loggedIn: Boolean): LinearLayout {
    val box = cardBox(UiTheme.CARD_LAVENDER)
    box.addView(cardTitle("친구와 함께 앉는 법", LineIcon.USERS))
    val steps = listOf(
        "1단계 · 로그인하기" to
            if (loggedIn) "로그인했어요. 다음 단계로 가요."
            else "프로필 탭에서 카카오·구글·이메일로 로그인해요.",
        "2단계 · 그룹 만들기 또는 코드 입력하기" to
            "그룹 화면에서 새로 만들거나, 친구가 보낸 그룹코드를 입력해 가입해요.",
        "3단계 · 그룹코드 보내기" to
            "그룹 카드의 그룹코드 옆 복사 버튼으로 복사해 친구에게 보내면, " +
                "친구가 로그인한 뒤 그룹 화면에 코드를 입력해 옆자리에 앉아요.",
    )
    for ((title, body) in steps) {
        box.addView(TextView(this).apply {
            text = title
            textSize = 14f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(UiTheme.TEXT)
            setPadding(0, dp(8), 0, 0)
        })
        box.addView(mutedText(body, 13f))
    }
    return box
}


/**
 * 테마 선택(밝게 기본/어둡게). 고급 설정 접힘 밖에 둬 바로 보이게 한다.
 * 앱 프로필 탭과 오버레이 패널 프로필 탭이 같은 항목을 쓴다.
 */
internal fun Context.themeSection(
    onAppearanceChanged: () -> Unit,
): LinearLayout {
    val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    box.addView(sectionTitle("테마"))
    val themeRow = ChipFlowLayout(this)
    val themeButtons = mutableListOf<Pair<String, Button>>()
    fun paintTheme() {
        val cur = Prefs.themeMode(this@themeSection)
        themeButtons.forEach { (mode, btn) -> styleChip(btn, mode == cur) }
    }
    for ((mode, label) in listOf(
        "light" to "밝게", "dark" to "어둡게",
    )) {
        val btn = Button(this).apply {
            text = label
            setOnClickListener {
                Prefs.setThemeMode(this@themeSection, mode)
                UiTheme.applyTheme(this@themeSection)
                paintTheme()
                onAppearanceChanged()
            }
        }
        themeButtons.add(mode to btn)
        themeRow.addView(btn)
    }
    paintTheme()
    box.addView(themeRow)
    return box
}

/**
 * 알림·화면(접근성) 설정 묶음. 앱과 오버레이 패널이 같은 항목을
 * 쓴다. 글자 크기가 바뀌면 [onAppearanceChanged]로 화면을
 * 다시 그리게 한다.
 */
internal fun Context.accessibilitySection(
    onAppearanceChanged: () -> Unit,
    onNotifyEnabled: () -> Unit,
): LinearLayout {
    val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
    box.addView(sectionTitle("알림"))
    box.addView(Switch(this).apply {
        text = "앱 밖 알림 (채팅·파일·말랑공)"
        isChecked = Prefs.notifyOutside(this@accessibilitySection)
        setTextColor(UiTheme.TEXT)
        setOnCheckedChangeListener { _, v ->
            Prefs.setNotifyOutside(this@accessibilitySection, v)
            if (v) onNotifyEnabled()
        }
    })
    box.addView(mutedText(
        "캐릭터가 화면에 안 보일 때만 알려요. 메시지 내용은 알림에 " +
            "넣지 않아요. 오버레이가 꺼져 있으면 알림도 오지 않아요.",
        12f,
    ))
    box.addView(sectionTitle("화면"))
    box.addView(mutedText("글자 크기 (기기 글자 크기에 더해져요)", 13f))
    val scaleRow = ChipFlowLayout(this)
    val scaleButtons = mutableListOf<Pair<Float, Button>>()
    fun paintScale() {
        val cur = Prefs.textScale(this)
        scaleButtons.forEach { (scale, btn) -> styleChip(btn, scale == cur) }
    }
    for ((scale, label) in listOf(
        1f to "보통", 1.125f to "크게", 1.25f to "아주 크게",
    )) {
        val btn = Button(this).apply {
            text = label
            setOnClickListener {
                Prefs.setTextScale(this@accessibilitySection, scale)
                paintScale()
                onAppearanceChanged()
            }
        }
        scaleButtons.add(scale to btn)
        scaleRow.addView(btn)
    }
    paintScale()
    box.addView(scaleRow)
    box.addView(Switch(this).apply {
        text = "움직임 줄이기"
        isChecked = Prefs.reduceMotion(this@accessibilitySection)
        setTextColor(UiTheme.TEXT)
        setOnCheckedChangeListener { _, v ->
            Prefs.setReduceMotion(this@accessibilitySection, v)
        }
    })
    box.addView(mutedText(
        "주민의 자율 행동과 공 애니메이션을 줄여요. 기기에서 " +
            "애니메이션을 끈 경우에도 자동으로 줄어요.",
        12f,
    ))
    return box
}
