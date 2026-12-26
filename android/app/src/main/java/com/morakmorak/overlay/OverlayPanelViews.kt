package com.morakmorak.overlay

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.drawable.GradientDrawable
import android.text.Layout
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.SeekBar
import android.widget.Switch
import android.widget.TextView
import java.time.LocalDate
import kotlin.math.abs

/**
 * OverlayService 설정 패널에서 분리한 뷰 빌더 모음.
 * 서비스 상태에 의존하지 않고 Context만 쓰는 것만 옮겼다
 * (동작 변경 없음, 호출부는 그대로). dp()는 OverlayViews.kt의
 * Context.dp 확장을 쓴다.
 */

/** 설정 패널 탭 제목 표시. wrapSettingsText가 크기 축소에서 제외한다. */
internal const val TAG_HEADING = "unmHeading"

internal fun Context.label(text: String, size: Float = 14f, bold: Boolean = false) = TextView(this).apply {
    this.text = text
    textSize = size
    setTextColor(UiTheme.TEXT)
    if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD)
    setPadding(0, dp(8), 0, dp(4))
}

/** 탭 제목. 앱 화면 페이지 제목(22sp)과 같은 크기다. */
internal fun Context.tabHeading(text: String) = TextView(this).apply {
    this.text = text
    textSize = 22f
    tag = TAG_HEADING
    setTypeface(typeface, android.graphics.Typeface.BOLD)
    setTextColor(UiTheme.TEXT)
    setPadding(0, dp(4), 0, dp(12))
}

/**
 * 설정 패널 표시 텍스트 전수 줄바꿈: 제목·설명·버튼·행 라벨·이름이
 * …로 잘리거나 요소 밖으로 나가지 않게 한다. 버튼 박스는 글씨
 * 내용+좌우 패딩 14dp 너비, 높이 36dp로 줄이고, 세로로 쌓인
 * 요소끼리 붙지 않게 위아래 마진을 최소 4dp씩 확보한다(간격 8dp).
 * 입력칸(EditText)은 한 줄 입력을 유지하되 행에서 눌리지 않게
 * 최소 너비만 푼다. 이름표·활동 알약 등 설정 밖 오버레이
 * 요소에는 적용하지 않는다.
 */
internal fun Context.wrapSettingsText(view: View) {
    // clip은 어디서도 풀지 않는다. 그림자는 배경 안쪽에 있어
    // 끊기지 않고, 스크롤 내용은 뷰포트를 탈출할 수 없다.
    with(UiTheme) { view.fixShadowClip() }
    // 쌓인 박스 요소 사이 간격 확보(흐름 레이아웃 안은 자체 간격).
    if ((view is Button || view is Switch || view is EditText) &&
        view.parent !is ChipFlowLayout
    ) {
        (view.layoutParams as? LinearLayout.LayoutParams)?.let { lp ->
            lp.topMargin = maxOf(lp.topMargin, dp(5))
            lp.bottomMargin = maxOf(lp.bottomMargin, dp(5))
        }
    }
    when (view) {
        is EditText -> {
            view.minWidth = 0
            view.setTextColor(UiTheme.TEXT)
            view.setHintTextColor(UiTheme.MUTED)
        }
        is Switch -> {
            view.setTextColor(UiTheme.TEXT)
            view.setSingleLine(false)
            view.ellipsize = null
            view.breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
            view.minHeight = dp(48)
            view.minimumHeight = dp(48)
            if (view.textSize > 13.5f * resources.displayMetrics.scaledDensity) view.textSize = 13.5f
            // 스위치 행 자체는 내용 너비만 차지하게 둔다.
            view.setPadding(view.paddingLeft, minOf(view.paddingTop, dp(2)), view.paddingRight, minOf(view.paddingBottom, dp(2)))
        }
        is Button -> {
            view.setSingleLine(false)
            view.ellipsize = null
            view.breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
            view.isAllCaps = false
            view.stateListAnimator = null
            // 그림자는 배경 안쪽 층이라 여기서 지우지 않는다.
            // 기본 Material 버튼의 거대한 최소 너비(88dp)·회색 알약
            // 배경이 패널 요소를 부풀리던 문제: 최소 크기를 풀고
            // 자체 배경이 없는 버튼은 옅은 크림 알약으로 바꾼다.
            if (view.text.isNotEmpty()) {
                view.minWidth = 0
                view.minimumWidth = 0
            } else {
                view.minimumWidth = dp(48)
            }
            view.minimumHeight = dp(48)
            view.minHeight = dp(48)
            if (view.background !is GradientDrawable &&
                view.background !is android.graphics.drawable.LayerDrawable
            ) {
                val danger = view.currentTextColor == UiTheme.DANGER_TEXT
                view.background = with(UiTheme) {
                    if (danger) {
                        pillShadowBg(UiTheme.DANGER_BG, UiTheme.DANGER_BORDER, shadowDp = 2)
                    } else {
                        pillShadowBg(UiTheme.SECONDARY, UiTheme.SECONDARY_BORDER, shadowDp = 2)
                    }
                }
                view.elevation = 0f
                if (!danger) {
                    view.setTextColor(UiTheme.ACCENT)
                }
            }
            if (view.textSize > 13.5f * resources.displayMetrics.scaledDensity) {
                view.textSize = 13.5f
            }
            view.includeFontPadding = false
            // 너비 = 글씨 + 좌우 패딩 14dp. 아이콘이 붙은 버튼도
            // 같은 패딩이라 박스가 글씨보다 훨씬 커지지 않는다.
            // 왼쪽 정렬 행 헤더(고급 설정 접기)는 패딩을 키우지 않는다.
            val sidePad = if (
                view.gravity and Gravity.HORIZONTAL_GRAVITY_MASK ==
                Gravity.START || view.gravity and
                Gravity.HORIZONTAL_GRAVITY_MASK == Gravity.LEFT
            ) {
                minOf(view.paddingLeft, dp(8))
            } else {
                dp(14)
            }
            view.setPadding(
                sidePad,
                minOf(view.paddingTop, dp(3)),
                sidePad,
                minOf(view.paddingBottom, dp(3)),
            )
        }
        is CheckBox -> {
            // 터치 영역 48dp: 라벨 포함 행 높이를 최소 48dp로 맞춘다.
            view.minHeight = dp(48)
            view.minimumHeight = dp(48)
            view.setSingleLine(false)
            view.ellipsize = null
            view.breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
        }
        is SeekBar -> {
            // 터치 영역 48dp: 슬라이더 잡는 높이를 최소 48dp로 맞춘다.
            view.minHeight = dp(48)
            view.minimumHeight = dp(48)
        }
        is TextView -> {
            view.setSingleLine(false)
            view.ellipsize = null
            view.breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
            // 탭 제목·홈 헤드라인은 앱 화면과 같은 크기를 유지한다.
            if (view.tag != TAG_HEADING &&
                view.textSize > 14f * resources.displayMetrics.scaledDensity
            ) {
                view.textSize = 14f
            }
        }
    }
    if (view is android.view.ViewGroup) {
        for (i in 0 until view.childCount) wrapSettingsText(view.getChildAt(i))
    }
}

internal fun Context.overlayPillButton(
    text: String,
    primary: Boolean = false,
    danger: Boolean = false,
    enabled: Boolean = true,
    onClick: () -> Unit,
): Button = Button(this).apply {
    this.text = text
    textSize = 13f
    isAllCaps = false
    stateListAnimator = null
    minHeight = dp(48)
    minimumHeight = dp(48)
    minWidth = 0
    minimumWidth = 0
    setSingleLine(false)
    ellipsize = null
    breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
    gravity = Gravity.CENTER
    includeFontPadding = false
    setPadding(dp(14), dp(3), dp(14), dp(3))
    with(UiTheme) { paintAction(primary = primary, danger = danger) }
    isEnabled = enabled
    alpha = if (enabled) 1f else 0.5f
    setOnClickListener { onClick() }
}

internal fun Context.sliderRow(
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
        label(title, bold = true),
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
        // 가로로 끌 때만 슬라이더가 잡고, 세로로 끌면 부모 스크롤이 가져간다.
        var downX = 0f
        var downY = 0f
        setOnTouchListener { v, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downX = event.x
                    downY = event.y
                    v.parent?.requestDisallowInterceptTouchEvent(true)
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = abs(event.x - downX)
                    val dy = abs(event.y - downY)
                    if (dy > dp(8) && dy > dx) {
                        v.parent?.requestDisallowInterceptTouchEvent(false)
                    }
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL ->
                    v.parent?.requestDisallowInterceptTouchEvent(false)
            }
            false
        }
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

internal fun Context.textFieldRow(
    hint: String,
    value: String,
    buttonText: String,
    onApply: (String) -> Unit,
): LinearLayout {
    val row = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
    }
    val edit = EditText(this).apply {
        this.hint = hint
        setText(value)
        setSingleLine(true)
        imeOptions = EditorInfo.IME_ACTION_DONE
        textSize = 15f
    }
    row.addView(
        edit,
        LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
    )
    row.addView(
        Button(this).apply {
            text = buttonText
            isAllCaps = false
            minWidth = 0
            minimumWidth = 0
            minHeight = dp(48)
            minimumHeight = dp(48)
            setSingleLine(false)
            ellipsize = null
            breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
            gravity = Gravity.CENTER
            setPadding(dp(14), dp(3), dp(14), dp(3))
            setOnClickListener { onApply(edit.text.toString()) }
        },
        LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { setMargins(dp(8), 0, 0, 0) },
    )
    edit.setOnEditorActionListener { _, actionId, _ ->
        if (actionId == EditorInfo.IME_ACTION_DONE) {
            onApply(edit.text.toString()); true
        } else false
    }
    return row
}

internal fun Context.noteText(text: String) = TextView(this).apply {
    this.text = text
    textSize = 12.5f
    setTextColor(UiTheme.MUTED)
    setLineSpacing(0f, 1.3f)
    setPadding(0, dp(4), 0, dp(4))
}

/** 고급 설정 접기: 제목을 누르면 펼치고 접는다(기본 접힘). */
internal fun Context.advancedSection(
    box: LinearLayout,
    title: String,
    build: (LinearLayout) -> Unit,
) {
    val section = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        visibility = View.GONE
    }
    build(section)
    var open = false
    fun chevron(open: Boolean) = lineIconDrawable(
        if (open) LineIcon.CHEVRON_DOWN else LineIcon.CHEVRON_RIGHT,
        UiTheme.TEXT, 16,
    )
    val header = Button(this).apply {
        text = title
        textSize = 14f
        isAllCaps = false
        minWidth = 0
        minimumWidth = 0
        minHeight = dp(48)
        minimumHeight = dp(48)
        setPadding(dp(4), dp(4), dp(8), dp(4))
        gravity = Gravity.START or Gravity.CENTER_VERTICAL
        setCompoundDrawablesWithIntrinsicBounds(chevron(false), null, null, null)
        compoundDrawablePadding = dp(6)
        setOnClickListener {
            open = !open
            section.visibility = if (open) View.VISIBLE else View.GONE
            setCompoundDrawablesWithIntrinsicBounds(chevron(open), null, null, null)
        }
    }
    box.addView(header)
    box.addView(section)
}

internal fun Context.summaryCard(
    title: String,
    icon: LineIcon,
    body: String,
    fill: Int = UiTheme.CARD,
    onClick: () -> Unit,
): LinearLayout {
    val card = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(14), dp(10), dp(14), dp(10))
        with(UiTheme) { asCard(fill, radiusDp = 18) }
        isClickable = true
        isFocusable = true
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { setMargins(0, 0, 0, dp(12)) }
        setOnClickListener { onClick() }
    }
    val titleRow = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
    }
    titleRow.addView(
        LineIconView(this, icon, UiTheme.ACCENT),
        LinearLayout.LayoutParams(dp(20), dp(20)).apply {
            setMargins(0, 0, dp(8), 0)
        },
    )
    titleRow.addView(
        TextView(this).apply {
            text = title
            textSize = 15f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(UiTheme.TEXT)
        },
        LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
    )
    titleRow.addView(
        LineIconView(this, LineIcon.CHEVRON_RIGHT, UiTheme.MUTED),
        LinearLayout.LayoutParams(dp(22), dp(22)),
    )
    card.addView(titleRow)
    card.addView(TextView(this).apply {
        text = body
        textSize = 13.5f
        setTextColor(UiTheme.MUTED)
        setPadding(0, dp(6), 0, 0)
    })
    return card
}

internal fun Context.drawSnapshotCharacter(
    canvas: Canvas, variant: String, bodyColor: Int, name: String,
    centerX: Float, baseY: Float, desaturate: Boolean,
    bubble: String? = null,
    customArt: CustomCharacterArt? = null,
    cellWidth: Float = 360f,
) {
    val view = CharacterView(this).apply {
        bare = true
        pixel = 9
        pose = Pose.IDLE
        this.variant = variant
        this.bodyColor = bodyColor
        this.customArt = customArt
        this.desaturate = desaturate
        seasonTint = NowPackage.seasonTintArgb(
            java.time.LocalDate.now(zone()).monthValue,
        )
    }
    val w = view.spriteWidth()
    val h = view.spriteHeight()
    view.measure(
        View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY),
        View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY),
    )
    view.layout(0, 0, w, h)
    canvas.save()
    canvas.translate(centerX - w / 2f, baseY - h)
    view.draw(canvas)
    canvas.restore()
    val namePaint = Paint().apply {
        isAntiAlias = true
        color = 0xFF2E2A24.toInt()
        textSize = 36f
        textAlign = Paint.Align.CENTER
    }
    // 긴 닉네임이 옆 칸·이미지 밖으로 나가지 않게 칸 너비에 맞춰 줄인다.
    val nameW = namePaint.measureText(name)
    if (nameW > cellWidth - 16f && nameW > 0f) {
        namePaint.textSize =
            maxOf(18f, 36f * (cellWidth - 16f) / nameW)
    }
    canvas.drawText(name, centerX, baseY + 52f, namePaint)
    if (!bubble.isNullOrBlank()) {
        val bubblePaint = Paint().apply {
            isAntiAlias = true
            color = 0xFFFFFCF7.toInt()
        }
        val bubbleTextPaint = Paint().apply {
            isAntiAlias = true
            color = 0xFF2E2A24.toInt()
            textSize = 32f
            textAlign = Paint.Align.CENTER
        }
        var textW = bubbleTextPaint.measureText(bubble)
        val maxBoxW = canvas.width - 40f
        if (textW + 44f > maxBoxW && textW > 0f) {
            bubbleTextPaint.textSize =
                maxOf(18f, 32f * (maxBoxW - 44f) / textW)
            textW = bubbleTextPaint.measureText(bubble)
        }
        val boxW = minOf(textW + 44f, maxBoxW)
        val boxH = 62f
        val left = (centerX - boxW / 2f)
            .coerceIn(20f, maxOf(20f, canvas.width - boxW - 20f))
        val top = baseY - h - boxH - 18f
        canvas.drawRoundRect(
            android.graphics.RectF(left, top, left + boxW, top + boxH),
            28f, 28f, bubblePaint,
        )
        canvas.drawText(bubble, left + boxW / 2f, top + 42f, bubbleTextPaint)
    }
}

/**
 * 14일 재생: 슬라이더를 움직이면 그날 개수와 기준(요즘 이쯤)이
 * 어떻게 변해 왔는지 보인다. 기록이 부족하면 샘플 기록으로
 * 작동 방식을 보여주고 라벨을 붙인다. 심사 동선 가이드와
 * 고정 시계는 웹 전용이라 여기에는 없다.
 */
internal fun Context.addReplayBlock(box: LinearLayout) {
    box.addView(label("14일 재생", bold = true))
    val today = LocalDate.now(zone())
    val realRecords = Prefs.quitRecords(this)
    val useSample = QuitDomain.recordedDaysInWindow(
        realRecords, System.currentTimeMillis(), zone(),
    ) < QuitDomain.PACE_MIN_RECORDED_DAYS
    val records = if (useSample) {
        NowPackage.sampleReplayRecords(today)
    } else {
        realRecords
    }
    box.addView(noteText(
        if (useSample) {
            "샘플 기록으로 본 작동 방식이에요. 기록이 쌓이면 내 기록으로 재생돼요. " +
                "심사 동선 가이드와 고정 시계는 웹 전용이에요."
        } else {
            "내 기록 재생이에요. 슬라이더를 움직이면 기준이 내려가는 장면이 보여요. " +
                "심사 동선 가이드와 고정 시계는 웹 전용이에요."
        },
    ))
    val frameText = TextView(this).apply {
        textSize = 15f
        setTextColor(UiTheme.TEXT)
        setPadding(0, dp(6), 0, dp(2))
    }
    val distanceText = TextView(this).apply {
        textSize = 14f
        setTextColor(UiTheme.MUTED)
    }
    val foot = FootprintView(this)
    fun render(offset: Int) {
        // offset 0 = 13일 전, 13 = 오늘
        val date = today.minusDays((13 - offset).toLong())
        val frame = NowPackage.replayFrame(
            records, date, java.time.LocalTime.now(zone()).hour, zone(),
        )
        frameText.text = NowPackage.replayPaceText(frame)
        val widths = frame.distanceWidths
        val dots = (widths * 2).toInt().coerceIn(0, 8)
        distanceText.text = if (frame.pace == null) {
            "요즘의 나 · 기록이 쌓이는 중"
        } else {
            "나 ●" + "─".repeat(dots) + "○ 요즘의 나"
        }
        val times = QuitDomain.timesOn(records, date)
        foot.times = times ?: emptyList()
        foot.dayStartMs = date.atStartOfDay(zone()).toInstant().toEpochMilli()
        foot.nowMs = foot.dayStartMs + 86_400_000L
        foot.recorded = times != null
        foot.shadowGapMs = null
        foot.invalidate()
    }
    box.addView(frameText)
    box.addView(distanceText)
    box.addView(
        foot,
        LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(30),
        ),
    )
    box.addView(SeekBar(this).apply {
        max = 13
        progress = 13
        setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(
                sb: SeekBar?, progress: Int, fromUser: Boolean,
            ) {
                render(progress)
            }
            override fun onStartTrackingTouch(sb: SeekBar?) {}
            override fun onStopTrackingTouch(sb: SeekBar?) {}
        })
    })
    box.addView(noteText("왼쪽이 13일 전, 오른쪽이 오늘이에요."))
    render(13)
}
