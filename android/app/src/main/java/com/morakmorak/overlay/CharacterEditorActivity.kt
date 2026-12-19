package com.morakmorak.overlay

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.text.InputFilter
import android.view.Gravity
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.TextView
import android.widget.Toast
import com.morakmorak.overlay.CharacterUi.buttonRow
import com.morakmorak.overlay.CharacterUi.cardBox
import com.morakmorak.overlay.CharacterUi.customPreview
import com.morakmorak.overlay.CharacterUi.dp
import com.morakmorak.overlay.CharacterUi.mutedText
import com.morakmorak.overlay.CharacterUi.styleChip
import com.morakmorak.overlay.CharacterUi.styleInput
import com.morakmorak.overlay.CharacterUi.stylePrimary
import com.morakmorak.overlay.CharacterUi.styleSoft
import com.morakmorak.overlay.CharacterUi.titleText

/**
 * 도트 에디터 화면.
 *
 * 모드:
 * - [MODE_NEW] 새로 만들기. 임시 저장이 남아 있으면 이어서 그린다.
 * - [MODE_EDIT_MINE] 내 복사본 수정. 원본(공유 캐릭터)은 건드리지 않는다.
 * - [MODE_COPY] 공유 캐릭터를 수정해서 내 복사본으로 저장한다.
 *
 * 저장은 내 복사본으로만 가고 심사 없이 바로 적용할 수 있다.
 * 공유판 등록은 심사 대기 상태로 들어가 승인 뒤에야 공개된다.
 */
class CharacterEditorActivity : Activity() {
    private var destroyed = false
    private var mode = MODE_NEW
    private var characterId: String? = null
    private var busy = false

    private lateinit var editor: PixelEditorView
    private lateinit var nameEdit: EditText
    private lateinit var preview: CharacterView
    private lateinit var paletteBox: LinearLayout
    private lateinit var zoomLabel: TextView
    private val sizeButtons = mutableListOf<Pair<Int, Button>>()
    private val toolButtons = mutableListOf<Pair<EditorTool, Button>>()
    private var palette: MutableList<Int> =
        CustomCharacterLogic.DEFAULT_PALETTE.toMutableList()
    private var selectedIndex = 0

    override fun onResume() {
        super.onResume()
        // 자기 앱 화면에서는 설정(태양) 아이콘이 내용을 가리지 않게 숨긴다.
        OverlayService.mainActivityVisible = true
        OverlayService.mainActivityVisibilityListener?.invoke()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        mode = intent.getStringExtra(EXTRA_MODE) ?: MODE_NEW
        characterId = intent.getStringExtra(EXTRA_CHARACTER_ID)
        val initialArt = intent.getStringExtra(EXTRA_ART_JSON)?.let { raw ->
            runCatching { Auth.parseCustomArt(org.json.JSONObject(raw)) }.getOrNull()
        } ?: if (mode == MODE_NEW) Prefs.editorDraft(this) else null

        val page = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(14), dp(16), dp(40))
            setBackgroundColor(0xFFF7F3EE.toInt())
        }
        page.addView(titleText(
            when (mode) {
                MODE_EDIT_MINE -> "내 캐릭터 수정"
                MODE_COPY -> "수정해서 내 캐릭터로"
                else -> "도트 캐릭터 만들기"
            },
        ))
        page.addView(mutedText(
            when (mode) {
                MODE_EDIT_MINE ->
                    "내 복사본만 바뀌어요. 원본 캐릭터와 다른 사람 화면은 그대로예요."
                MODE_COPY ->
                    "고친 그림은 내 복사본으로 저장돼요. 원본은 바뀌지 않아요."
                else ->
                    "찍어서 그리고 내 캐릭터로 바로 쓸 수 있어요. " +
                        "공유판에 올리면 심사를 거쳐 공개돼요."
            },
            14f,
        ).apply { setPadding(0, dp(4), 0, dp(8)) })

        // 이름 + 미리보기
        val nameCard = cardBox()
        nameCard.orientation = LinearLayout.HORIZONTAL
        nameCard.gravity = Gravity.CENTER_VERTICAL
        preview = customPreview(
            initialArt ?: blankArt(), pixel = 2,
        )
        nameCard.addView(preview)
        val nameCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), 0, 0, 0)
        }
        nameEdit = EditText(this).apply {
            hint = "캐릭터 이름 (1~20자)"
            setSingleLine(true)
            filters = arrayOf(
                InputFilter.LengthFilter(CustomCharacterLogic.MAX_NAME_LENGTH),
            )
            setText(initialArt?.name ?: "")
        }
        styleInput(nameEdit)
        nameCol.addView(nameEdit)
        nameCol.addView(mutedText("이름표가 아니라 캐릭터 이름이에요.", 12f).apply {
            setPadding(0, dp(6), 0, 0)
        })
        nameCard.addView(
            nameCol,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        page.addView(nameCard)

        // 도트 크기
        page.addView(mutedText("도트 크기", 14f).apply {
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setPadding(0, dp(4), 0, dp(6))
        })
        val sizeRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
        }
        CustomCharacterLogic.SIZES.forEach { size ->
            val btn = Button(this).apply {
                text = "${size}×${size}"
                setOnClickListener { onSizeSelected(size) }
            }
            sizeButtons.add(size to btn)
            sizeRow.addView(
                btn,
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                    .apply { setMargins(dp(3), 0, dp(3), 0) },
            )
        }
        page.addView(sizeRow)

        // 캔버스
        val canvasCard = cardBox()
        canvasCard.setPadding(dp(10), dp(10), dp(10), dp(10))
        editor = PixelEditorView(this)
        val startArt = initialArt ?: blankArt()
        palette = startArt.palette.toMutableList()
            .ifEmpty { CustomCharacterLogic.DEFAULT_PALETTE.toMutableList() }
        selectedIndex = 0
        editor.setArt(startArt.size, startArt.pixels, palette)
        editor.selectedIndex = selectedIndex
        editor.onChanged = {
            refreshPreview()
            if (mode == MODE_NEW) {
                Prefs.setEditorDraft(this, currentArtOrNull())
            }
        }
        editor.onZoomChanged = { zoom ->
            zoomLabel.text = "${(zoom * 100).toInt()}%"
        }
        canvasCard.addView(
            editor,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(340),
            ),
        )
        // 확대·축소
        zoomLabel = mutedText("100%", 14f).apply {
            gravity = Gravity.CENTER
        }
        val zoomOutBtn = Button(this).apply {
            text = "축소"
            setOnClickListener { editor.zoomBy(1f / 1.5f) }
        }
        styleSoft(zoomOutBtn)
        val zoomInBtn = Button(this).apply {
            text = "확대"
            setOnClickListener { editor.zoomBy(1.5f) }
        }
        styleSoft(zoomInBtn)
        val zoomFitBtn = Button(this).apply {
            text = "맞춤"
            setOnClickListener { editor.resetZoom() }
        }
        styleSoft(zoomFitBtn)
        val zoomRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            addView(
                zoomOutBtn,
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                    .apply { setMargins(0, dp(8), dp(4), 0) },
            )
            addView(
                zoomLabel,
                LinearLayout.LayoutParams(dp(64), LinearLayout.LayoutParams.WRAP_CONTENT)
                    .apply { setMargins(0, dp(8), 0, 0) },
            )
            addView(
                zoomInBtn,
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                    .apply { setMargins(dp(4), dp(8), dp(4), 0) },
            )
            addView(
                zoomFitBtn,
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                    .apply { setMargins(dp(4), dp(8), 0, 0) },
            )
        }
        canvasCard.addView(zoomRow)
        canvasCard.addView(mutedText(
            "두 손가락으로 벌리면 확대되고, 끌면 화면이 움직여요.",
            12f,
        ).apply { setPadding(0, dp(6), 0, 0) })
        page.addView(canvasCard)

        // 도구
        val toolRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
        }
        listOf(
            EditorTool.PEN to "찍기",
            EditorTool.ERASER to "지우개",
            EditorTool.FILL to "채우기",
            EditorTool.MOVE to "이동",
        ).forEach { (tool, label) ->
            val btn = Button(this).apply {
                text = label
                setOnClickListener {
                    editor.tool = tool
                    paintToolButtons()
                }
            }
            toolButtons.add(tool to btn)
            toolRow.addView(
                btn,
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                    .apply { setMargins(dp(3), 0, dp(3), 0) },
            )
        }
        page.addView(toolRow)
        val undoBtn = Button(this).apply {
            text = "되돌리기"
            setOnClickListener {
                if (!editor.undo()) toast("되돌릴 게 없어요")
                paintSizeButtons()
            }
        }
        styleSoft(undoBtn)
        val clearBtn = Button(this).apply {
            text = "전체 지우기"
            setOnClickListener {
                editor.clearAll()
            }
        }
        styleSoft(clearBtn)
        page.addView(buttonRow(undoBtn, clearBtn))

        // 색상 팔레트
        page.addView(mutedText("색상", 14f).apply {
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setPadding(0, dp(14), 0, dp(6))
        })
        paletteBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        page.addView(paletteBox)
        val addColorBtn = Button(this).apply {
            text = "색 추가"
            setOnClickListener { showColorPicker(editIndex = null) }
        }
        styleSoft(addColorBtn)
        val editColorBtn = Button(this).apply {
            text = "선택한 색 바꾸기"
            setOnClickListener { showColorPicker(editIndex = selectedIndex) }
        }
        styleSoft(editColorBtn)
        page.addView(buttonRow(addColorBtn, editColorBtn))
        page.addView(mutedText(
            "색은 최대 ${CustomCharacterLogic.MAX_PALETTE}개까지 쓸 수 있어요. " +
                "안 쓰는 색은 저장할 때 자동으로 정리돼요.",
            12f,
        ).apply { setPadding(0, dp(4), 0, dp(16)) })

        // 저장 액션
        val saveApplyBtn = Button(this).apply {
            text = when (mode) {
                MODE_EDIT_MINE -> "수정 저장"
                else -> "내 캐릭터로 저장"
            }
            setOnClickListener { saveMine(apply = true) }
        }
        stylePrimary(saveApplyBtn)
        page.addView(
            saveApplyBtn,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ),
        )
        val saveOnlyBtn = Button(this).apply {
            text = if (mode == MODE_EDIT_MINE) "수정하고 적용하기" else "저장만 하기"
            setOnClickListener {
                // 수정 모드에서는 기본 저장이 적용 상태를 유지하므로,
                // 이 버튼은 적용까지 함께 한다.
                saveMine(apply = mode == MODE_EDIT_MINE)
            }
        }
        styleSoft(saveOnlyBtn)
        val shareBtn = Button(this).apply {
            text = "공유판에 등록"
            setOnClickListener { confirmShare() }
        }
        styleSoft(shareBtn)
        page.addView(buttonRow(saveOnlyBtn, shareBtn))
        page.addView(mutedText(
            "공유판 등록은 심사 뒤에 공개돼요. 심사 중에는 다른 사람에게 보이지 않아요.",
            12f,
        ).apply { setPadding(0, dp(4), 0, 0) })

        setContentView(ScrollView(this).apply {
            fitsSystemWindows = true
            clipToPadding = false
            setBackgroundColor(0xFFF7F3EE.toInt())
            addView(page)
        })
        paintSizeButtons()
        paintToolButtons()
        paintPalette()
        refreshPreview()
    }

    override fun onPause() {
        OverlayService.mainActivityVisible = false
        OverlayService.mainActivityVisibilityListener?.invoke()
        super.onPause()
        // 이름만 바꾼 경우도 임시 저장에 남긴다.
        if (mode == MODE_NEW && ::editor.isInitialized) {
            currentArtOrNull()?.let { Prefs.setEditorDraft(this, it) }
        }
    }

    override fun onDestroy() {
        destroyed = true
        super.onDestroy()
    }

    private fun blankArt(): CustomCharacterArt = CustomCharacterArt(
        name = "",
        size = 28,
        palette = CustomCharacterLogic.DEFAULT_PALETTE,
        pixels = CustomCharacterLogic.blankPixels(28),
    )

    /** 이름이 비어도 임시 저장할 수 있게 만든 현재 그림. */
    private fun currentArtOrNull(): CustomCharacterArt? {
        val art = CustomCharacterArt(
            name = nameEdit.text.toString().trim().ifBlank { "내 캐릭터" },
            size = editor.artSize,
            palette = palette.toList(),
            pixels = editor.pixels(),
        )
        return art.takeIf { it.coloredCount > 0 }
    }

    /** 검증까지 마친 현재 그림. 문제가 있으면 안내하고 null. */
    private fun validatedArt(): CustomCharacterArt? {
        val name = nameEdit.text.toString().trim()
        if (name.isEmpty()) {
            toast("캐릭터 이름을 적어 주세요")
            return null
        }
        if (editor.coloredCount() == 0) {
            toast("아직 그림이 비어 있어요. 한 칸이라도 찍어 주세요")
            return null
        }
        val art = CustomCharacterArt(name, editor.artSize, palette.toList(), editor.pixels())
        if (!art.isValid()) {
            toast("이름이나 그림을 확인해 주세요")
            return null
        }
        return art
    }

    private fun refreshPreview() {
        preview.customArt = CustomCharacterArt(
            name = nameEdit.text.toString().trim().ifBlank { "내 캐릭터" },
            size = editor.artSize,
            palette = palette.toList(),
            pixels = editor.pixels(),
        )
        preview.invalidate()
    }

    private fun paintSizeButtons() {
        sizeButtons.forEach { (size, btn) ->
            styleChip(btn, size == editor.artSize)
        }
    }

    private fun paintToolButtons() {
        toolButtons.forEach { (tool, btn) ->
            styleChip(btn, tool == editor.tool)
        }
    }

    private fun onSizeSelected(size: Int) {
        if (size == editor.artSize) return
        if (size < editor.artSize && editor.coloredCount() > 0) {
            AlertDialog.Builder(this)
                .setTitle("${size}×${size}로 줄일까요?")
                .setMessage("가는 선이나 작은 점이 뭉개질 수 있어요. 되돌리기로 되돌릴 수 있어요.")
                .setPositiveButton("줄이기") { _, _ ->
                    editor.resize(size)
                    paintSizeButtons()
                }
                .setNegativeButton("취소", null)
                .show()
        } else {
            editor.resize(size)
            paintSizeButtons()
        }
    }

    /** 팔레트 스와치 다시 그리기. 8개씩 줄바꿈한다. */
    private fun paintPalette() {
        paletteBox.removeAllViews()
        palette.withIndex().chunked(8).forEach { chunk ->
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
            }
            chunk.forEach { (index, color) ->
                val swatch = TextView(this).apply {
                    background = GradientDrawable().apply {
                        cornerRadius = dp(10).toFloat()
                        setColor(color)
                        setStroke(
                            if (index == selectedIndex) dp(3) else dp(1),
                            if (index == selectedIndex) {
                                0xFF6D5A7E.toInt()
                            } else {
                                0xFFE4DAD0.toInt()
                            },
                        )
                    }
                    contentDescription = "색상 ${index + 1}"
                    isClickable = true
                    isFocusable = true
                    setOnClickListener {
                        selectedIndex = index
                        editor.selectedIndex = index
                        if (editor.tool == EditorTool.ERASER ||
                            editor.tool == EditorTool.MOVE
                        ) {
                            editor.tool = EditorTool.PEN
                            paintToolButtons()
                        }
                        paintPalette()
                    }
                }
                row.addView(
                    swatch,
                    LinearLayout.LayoutParams(0, dp(40), 1f)
                        .apply { setMargins(dp(3), dp(3), dp(3), dp(3)) },
                )
            }
            // 마지막 줄 빈칸을 채워 스와치 크기를 맞춘다.
            repeat(8 - chunk.size) {
                row.addView(
                    TextView(this),
                    LinearLayout.LayoutParams(0, dp(40), 1f)
                        .apply { setMargins(dp(3), dp(3), dp(3), dp(3)) },
                )
            }
            paletteBox.addView(row)
        }
    }

    /** 색 고르기 다이얼로그(RGB 슬라이더 + hex 입력). */
    private fun showColorPicker(editIndex: Int?) {
        if (editIndex == null && palette.size >= CustomCharacterLogic.MAX_PALETTE) {
            toast("색은 최대 ${CustomCharacterLogic.MAX_PALETTE}개까지예요")
            return
        }
        val start = editIndex?.let { palette.getOrNull(it) } ?: 0xFFF6A08C.toInt()
        var red = Color.red(start)
        var green = Color.green(start)
        var blue = Color.blue(start)

        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(12), dp(20), dp(4))
        }
        val swatch = TextView(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(52),
            )
        }
        val hexEdit = EditText(this).apply {
            setSingleLine(true)
            hint = "#RRGGBB"
        }
        styleInput(hexEdit)
        fun paintSwatch() {
            val color = Color.rgb(red, green, blue)
            swatch.background = GradientDrawable().apply {
                cornerRadius = dp(14).toFloat()
                setColor(color)
                setStroke(dp(1), 0xFFE4DAD0.toInt())
            }
            val hex = CustomCharacterLogic.formatColorHex(color)
            if (hexEdit.text.toString() != hex) hexEdit.setText(hex)
        }
        box.addView(swatch)
        fun channelRow(label: String, value: Int, onChange: (Int) -> Unit) {
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }
            row.addView(mutedText(label, 14f).apply {
                layoutParams = LinearLayout.LayoutParams(dp(28), LinearLayout.LayoutParams.WRAP_CONTENT)
            })
            row.addView(
                SeekBar(this).apply {
                    max = 255
                    progress = value
                    setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                        override fun onProgressChanged(sb: SeekBar?, p: Int, fromUser: Boolean) {
                            if (fromUser) {
                                onChange(p)
                                paintSwatch()
                            }
                        }
                        override fun onStartTrackingTouch(sb: SeekBar?) {}
                        override fun onStopTrackingTouch(sb: SeekBar?) {}
                    })
                },
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
            )
            box.addView(row)
        }
        channelRow("R", red) { red = it }
        channelRow("G", green) { green = it }
        channelRow("B", blue) { blue = it }
        box.addView(hexEdit)
        paintSwatch()

        AlertDialog.Builder(this)
            .setTitle(if (editIndex == null) "색 추가" else "색 바꾸기")
            .setView(box)
            .setPositiveButton("확인") { _, _ ->
                val typed = CustomCharacterLogic.parseColorHex(
                    hexEdit.text.toString().trim(),
                )
                val color = typed ?: Color.rgb(red, green, blue)
                if (editIndex != null && editIndex in palette.indices) {
                    palette[editIndex] = color
                    selectedIndex = editIndex
                } else {
                    // 이미 있는 색이면 새로 넣지 않고 그 색을 고른다.
                    val existing = palette.indexOf(color)
                    if (existing >= 0) {
                        selectedIndex = existing
                    } else {
                        palette.add(color)
                        selectedIndex = palette.lastIndex
                    }
                }
                editor.palette = palette.toList()
                editor.selectedIndex = selectedIndex
                editor.invalidate()
                paintPalette()
                refreshPreview()
            }
            .setNegativeButton("취소", null)
            .show()
    }

    /** 내 복사본으로 저장(수정 모드면 기존 복사본 갱신). */
    private fun saveMine(apply: Boolean) {
        if (busy) return
        val art = validatedArt() ?: return
        if (Auth.loadUser(this) == null) {
            toast("로그인하면 저장할 수 있어요. 그림은 임시 저장해 뒀어요")
            if (mode == MODE_NEW) Prefs.setEditorDraft(this, art)
            return
        }
        busy = true
        Thread {
            try {
                val applied: AppliedCustomCharacter? = when {
                    mode == MODE_EDIT_MINE && characterId != null -> {
                        val saved = Auth.updateMyCustomCharacter(this, characterId!!, art)
                        val current = Prefs.appliedCustom(this)
                        when {
                            apply -> Auth.applyCustomCharacter(this, "mine", saved.id)
                            current?.source == "mine" && current.id == saved.id ->
                                current.copy(art = saved.art)
                            else -> null
                        }
                    }
                    else -> {
                        val saved = Auth.createMyCustomCharacter(
                            this,
                            art,
                            sourceSharedCharacterId =
                                if (mode == MODE_COPY) characterId else null,
                            apply = apply,
                        )
                        if (apply) {
                            AppliedCustomCharacter("mine", saved.id, saved.art)
                        } else {
                            null
                        }
                    }
                }
                if (applied != null) Prefs.setAppliedCustom(this, applied)
                if (mode == MODE_NEW) Prefs.setEditorDraft(this, null)
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    busy = false
                    toast(
                        when {
                            applied != null -> "내 캐릭터로 적용했어요"
                            mode == MODE_EDIT_MINE -> "수정했어요"
                            else -> "내 캐릭터에 저장했어요"
                        },
                    )
                    refreshOverlay()
                    setResult(RESULT_OK)
                    finish()
                }
            } catch (e: Auth.ApiException) {
                runOnUiThread {
                    if (!destroyed) {
                        busy = false
                        toast(Auth.errorMessage(e.code))
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    if (!destroyed) {
                        busy = false
                        toast("네트워크 문제가 생겼어요. 잠시 뒤 다시 해주세요")
                    }
                }
            }
        }.start()
    }

    private fun confirmShare() {
        if (busy) return
        val art = validatedArt() ?: return
        if (Auth.loadUser(this) == null) {
            toast("로그인하면 공유판에 등록할 수 있어요. 그림은 임시 저장해 뒀어요")
            if (mode == MODE_NEW) Prefs.setEditorDraft(this, art)
            return
        }
        AlertDialog.Builder(this)
            .setTitle("공유판에 등록할까요?")
            .setMessage(
                "등록하면 심사 대기 상태가 돼요. 승인되기 전에는 " +
                    "다른 사람에게 보이지 않고, 승인되면 공유 탭에 공개돼요.\n" +
                    "성적·혐오·잔혹한 그림이나 욕설·사칭 이름은 거절될 수 있어요.",
            )
            .setPositiveButton("등록하기") { _, _ -> share(art) }
            .setNegativeButton("취소", null)
            .show()
    }

    private fun share(art: CustomCharacterArt) {
        busy = true
        Thread {
            try {
                Auth.createSharedCharacter(this, art)
                if (mode == MODE_NEW) Prefs.setEditorDraft(this, null)
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    busy = false
                    toast("심사 대기로 등록했어요. 승인되면 공유 탭에 공개돼요")
                    setResult(RESULT_OK)
                    finish()
                }
            } catch (e: Auth.ApiException) {
                runOnUiThread {
                    if (!destroyed) {
                        busy = false
                        toast(Auth.errorMessage(e.code))
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    if (!destroyed) {
                        busy = false
                        toast("네트워크 문제가 생겼어요. 잠시 뒤 다시 해주세요")
                    }
                }
            }
        }.start()
    }

    private fun refreshOverlay() {
        if (!OverlayService.isRunning) return
        runCatching {
            startService(
                Intent(this, OverlayService::class.java)
                    .setAction(OverlayService.ACTION_REFRESH),
            )
        }
    }

    private fun toast(msg: String) =
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()

    companion object {
        const val EXTRA_MODE = "mode"
        const val EXTRA_CHARACTER_ID = "characterId"
        const val EXTRA_ART_JSON = "artJson"
        const val MODE_NEW = "new"
        const val MODE_EDIT_MINE = "editMine"
        const val MODE_COPY = "copy"

        fun newIntent(context: Context): Intent =
            Intent(context, CharacterEditorActivity::class.java)
                .putExtra(EXTRA_MODE, MODE_NEW)

        fun editMineIntent(context: Context, character: MyCustomCharacter): Intent =
            Intent(context, CharacterEditorActivity::class.java)
                .putExtra(EXTRA_MODE, MODE_EDIT_MINE)
                .putExtra(EXTRA_CHARACTER_ID, character.id)
                .putExtra(EXTRA_ART_JSON, Auth.customArtToJson(character.art).toString())

        fun copyIntent(context: Context, character: SharedCharacter): Intent =
            Intent(context, CharacterEditorActivity::class.java)
                .putExtra(EXTRA_MODE, MODE_COPY)
                .putExtra(EXTRA_CHARACTER_ID, character.id)
                .putExtra(EXTRA_ART_JSON, Auth.customArtToJson(character.art).toString())
    }
}
