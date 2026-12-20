package com.morakmorak.overlay

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import com.morakmorak.overlay.CharacterUi.buttonRow
import com.morakmorak.overlay.CharacterUi.cardBox
import com.morakmorak.overlay.CharacterUi.customPreview
import com.morakmorak.overlay.CharacterUi.dp
import com.morakmorak.overlay.CharacterUi.mutedText
import com.morakmorak.overlay.CharacterUi.styleChip
import com.morakmorak.overlay.CharacterUi.stylePrimary
import com.morakmorak.overlay.CharacterUi.styleSoft
import com.morakmorak.overlay.CharacterUi.titleText

/**
 * 캐릭터 공유 화면. [공유]·[랭킹]·[내 캐릭터] 탭으로 나뉜다.
 *
 * - 공유: 최신순/좋아요순 목록, 좋아요·즐겨찾기·신고,
 *   바로 적용, 수정해서 내 복사본으로 쓰기.
 * - 랭킹: 좋아요순 상위 10위. 1·2·3위는 강조 카드로,
 *   4~10위는 목록으로 보여준다(서버가 3위까지만 주면 그만큼만).
 *   카드 액션은 공유 탭과 같다.
 * - 내 캐릭터: 적용 중 표시와 프리셋 복귀, 내 복사본(적용·수정·삭제),
 *   즐겨찾기(적용·수정 복사본), 내가 공유한 캐릭터의 심사 상태.
 *
 * 심사 대기·거절·숨김 캐릭터는 공유 목록에 나오지 않고
 * 내 캐릭터 탭에서 본인에게만 상태가 보인다.
 */
class CharacterShareActivity : Activity() {
    private var destroyed = false
    private var currentTab = TAB_SHARE
    private var sort = "latest"

    private lateinit var shareBox: LinearLayout
    private lateinit var rankingBox: LinearLayout
    private lateinit var myBox: LinearLayout
    private val tabButtons = mutableListOf<Pair<Int, Button>>()
    private val sortButtons = mutableListOf<Pair<String, Button>>()

    private var ranking: List<SharedCharacter> = emptyList()
    private var sharedList: List<SharedCharacter> = emptyList()
    private var sharedNextOffset: Int? = null
    private var favorites: List<SharedCharacter> = emptyList()
    private var myCopies: List<MyCustomCharacter> = emptyList()
    private var myShared: List<SharedCharacter> = emptyList()
    private var loadingShare = false
    private var shareError = false
    private var loadingMy = false
    private val pendingIds = mutableSetOf<String>()

    override fun onResume() {
        super.onResume()
        // 자기 앱 화면에서는 설정(태양) 아이콘이 내용을 가리지 않게 숨긴다.
        OverlayService.mainActivityVisible = true
        OverlayService.mainActivityVisibilityListener?.invoke()
    }

    override fun onPause() {
        OverlayService.mainActivityVisible = false
        OverlayService.mainActivityVisibilityListener?.invoke()
        super.onPause()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        UiTheme.applyTheme(this)
        setTheme(UiTheme.activityThemeRes())
        super.onCreate(savedInstanceState)
        UiTheme.applyTheme(this)
        currentTab = intent.getIntExtra(EXTRA_TAB, TAB_SHARE)
            .coerceIn(TAB_SHARE, TAB_MY)

        val page = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(14), dp(16), dp(40))
            setBackgroundColor(UiTheme.BG)
        }
        page.addView(titleText("캐릭터"))
        page.addView(mutedText(
            "직접 만든 도트 캐릭터를 쓰고, 마음에 드는 캐릭터를 골라 적용해요.",
            14f,
        ).apply { setPadding(0, dp(4), 0, dp(8)) })

        // 탭 칩은 내용 크기 그대로 흐르게 둔다(균등 분할 금지).
        // 좁은 화면·큰 글씨에서는 ChipFlowLayout이 다음 줄로 넘긴다.
        val tabRow = ChipFlowLayout(this)
        listOf(
            TAB_SHARE to "공유",
            TAB_RANKING to "랭킹",
            TAB_MY to "내 캐릭터",
        ).forEach { (tab, label) ->
            val btn = Button(this).apply {
                text = label
                setOnClickListener { selectTab(tab) }
            }
            tabButtons.add(tab to btn)
            tabRow.addView(btn)
        }
        page.addView(tabRow)

        shareBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        rankingBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        myBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        page.addView(shareBox)
        page.addView(rankingBox)
        page.addView(myBox)

        with(UiTheme) { page.allowShadowOverflow() }
        setContentView(ScrollView(this).apply {
            fitsSystemWindows = true
            clipToPadding = true
            setBackgroundColor(UiTheme.BG)
            addView(page)
        })
        selectTab(currentTab)
        loadShare(reset = true)
        loadMy()
        renderAll()
    }

    override fun onDestroy() {
        destroyed = true
        super.onDestroy()
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQUEST_EDITOR && resultCode == RESULT_OK) {
            loadShare(reset = true)
            loadMy()
            renderAll()
        }
    }

    private fun selectTab(tab: Int) {
        currentTab = tab
        tabButtons.forEach { (key, btn) -> styleChip(btn, key == tab) }
        shareBox.visibility = if (tab == TAB_SHARE) View.VISIBLE else View.GONE
        rankingBox.visibility =
            if (tab == TAB_RANKING) View.VISIBLE else View.GONE
        myBox.visibility = if (tab == TAB_MY) View.VISIBLE else View.GONE
        if (tab == TAB_MY) loadMy()
    }

    // ---------- 데이터 ----------

    private fun loadShare(reset: Boolean) {
        if (Auth.loadUser(this) == null) {
            renderAll()
            return
        }
        if (loadingShare) return
        val offset = if (reset) 0 else sharedNextOffset ?: return
        loadingShare = true
        shareError = false
        // 새로고침 중임을 공유·랭킹 탭 모두에 바로 보여준다.
        renderAll()
        val sortSnapshot = sort
        Thread {
            try {
                val (list, rank, next) =
                    Auth.sharedCharacters(this, sortSnapshot, offset)
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    loadingShare = false
                    if (sortSnapshot != sort) {
                        // 정렬이 바뀐 사이 도착한 응답은 버리고 다시 받는다.
                        loadShare(reset = true)
                        return@runOnUiThread
                    }
                    shareError = false
                    // 랭킹은 좋아요순 상위 10위까지만 쓴다.
                    // 서버가 아직 3위까지만 줘도 그대로 동작한다.
                    ranking = rank.distinctBy { it.id }.take(10)
                    sharedList = if (reset) list else sharedList + list
                    sharedNextOffset = next
                    renderAll()
                }
            } catch (e: Exception) {
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    loadingShare = false
                    shareError = true
                    renderAll()
                }
            }
        }.start()
    }

    private fun loadMy() {
        if (Auth.loadUser(this) == null) {
            renderMy()
            return
        }
        if (loadingMy) return
        loadingMy = true
        Thread {
            try {
                val copies = Auth.myCustomCharacters(this)
                // 즐겨찾기는 상한 100개라 최대 두 페이지까지 모두 받는다.
                val favs = mutableListOf<SharedCharacter>()
                var favOffset: Int? = 0
                while (favOffset != null) {
                    val (page, next) = Auth.favoriteCharacters(this, favOffset)
                    favs.addAll(page)
                    favOffset = next
                }
                val mine = Auth.mySharedCharacters(this)
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    loadingMy = false
                    myCopies = copies
                    favorites = favs
                    myShared = mine
                    renderMy()
                }
            } catch (e: Exception) {
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    loadingMy = false
                    renderMy(error = true)
                }
            }
        }.start()
    }

    private fun renderAll() {
        renderShare(error = shareError)
        renderRanking(error = shareError)
        renderMy()
        // 동적으로 다시 그린 카드 그림자도 경계에서 끊기지 않게.
        with(UiTheme) {
            shareBox.allowShadowOverflow()
            rankingBox.allowShadowOverflow()
            myBox.allowShadowOverflow()
        }
    }

    /** 좋아요·즐겨찾기 낙관적 반영: 모든 목록의 같은 캐릭터를 함께 바꾼다. */
    private fun updateSharedEverywhere(
        id: String,
        transform: (SharedCharacter) -> SharedCharacter,
    ) {
        ranking = ranking.map { if (it.id == id) transform(it) else it }
        sharedList = sharedList.map { if (it.id == id) transform(it) else it }
        favorites = favorites.map { if (it.id == id) transform(it) else it }
        myShared = myShared.map { if (it.id == id) transform(it) else it }
    }

    // ---------- 공유 탭 ----------

    private fun renderShare(error: Boolean = false) {
        shareBox.removeAllViews()
        if (Auth.loadUser(this) == null) {
            shareBox.addView(loginNoticeCard())
            return
        }
        val sortRow = ChipFlowLayout(this)
        sortButtons.clear()
        listOf("latest" to "최신순", "likes" to "좋아요순").forEach { (key, label) ->
            val btn = Button(this).apply {
                text = label
                setOnClickListener {
                    if (sort != key) {
                        sort = key
                        loadShare(reset = true)
                        renderShare()
                    }
                }
            }
            sortButtons.add(key to btn)
            styleChip(btn, key == sort)
            sortRow.addView(btn)
        }
        val refreshBtn = Button(this).apply {
            text = "새로고침"
            setOnClickListener {
                loadShare(reset = true)
                loadMy()
            }
        }
        styleSoft(refreshBtn)
        sortRow.addView(refreshBtn)
        shareBox.addView(sortRow)

        if (error && sharedList.isEmpty()) {
            shareBox.addView(mutedText(
                "목록을 불러오지 못했어요. 연결을 확인하고 새로고침해 주세요.",
                14f,
            ))
            return
        }
        shareBox.addView(sectionTitle(
            if (sort == "likes") "좋아요순" else "최신순",
        ))
        if (sharedList.isEmpty()) {
            shareBox.addView(mutedText(
                if (loadingShare) "불러오는 중이에요…"
                else "아직 공개된 캐릭터가 없어요. 첫 캐릭터를 만들어 공유해 보세요.",
                14f,
            ).apply { setPadding(0, dp(4), 0, dp(12)) })
        } else {
            sharedList.forEach { character ->
                shareBox.addView(sharedCard(character, rankBadge = character.rank))
            }
        }
        if (sharedNextOffset != null) {
            val moreBtn = Button(this).apply {
                text = "더 보기"
                setOnClickListener { loadShare(reset = false) }
            }
            styleSoft(moreBtn)
            shareBox.addView(
                moreBtn,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { setMargins(0, dp(4), 0, dp(8)) },
            )
        }
    }

    // ---------- 랭킹 탭 ----------

    private fun renderRanking(error: Boolean = false) {
        rankingBox.removeAllViews()
        if (Auth.loadUser(this) == null) {
            rankingBox.addView(loginNoticeCard())
            return
        }
        rankingBox.addView(mutedText(
            "좋아요가 많은 캐릭터부터 상위 10위까지 보여줘요.",
            14f,
        ).apply { setPadding(0, dp(8), 0, 0) })
        rankingBox.addView(mutedText(
            "좋아요가 같으면 공유 수가 많은 순, " +
                "그것도 같으면 먼저 기록에 도달한 순이에요.",
            13f,
        ).apply { setPadding(0, dp(8), 0, dp(4)) })
        val refreshRow = ChipFlowLayout(this)
        val refreshBtn = Button(this).apply {
            text = "새로고침"
            setOnClickListener { loadShare(reset = true) }
        }
        styleSoft(refreshBtn)
        refreshRow.addView(refreshBtn)
        rankingBox.addView(refreshRow)

        if (error && ranking.isEmpty()) {
            rankingBox.addView(mutedText(
                "랭킹을 불러오지 못했어요. 연결을 확인하고 새로고침해 주세요.",
                14f,
            ).apply { setPadding(0, dp(4), 0, dp(12)) })
            return
        }
        if (ranking.isEmpty()) {
            rankingBox.addView(mutedText(
                if (loadingShare) "불러오는 중이에요…"
                else "아직 랭킹에 오른 캐릭터가 없어요. " +
                    "공유 탭에서 마음에 드는 캐릭터에 좋아요를 눌러 보세요.",
                14f,
            ).apply { setPadding(0, dp(4), 0, dp(12)) })
            return
        }
        if (loadingShare) {
            rankingBox.addView(mutedText(
                "불러오는 중이에요…",
                13f,
            ).apply { setPadding(0, dp(4), 0, 0) })
        } else if (error) {
            rankingBox.addView(mutedText(
                "새로 불러오지 못했어요. 이전 랭킹을 보여주고 있어요.",
                13f,
            ).apply { setPadding(0, dp(4), 0, 0) })
        }
        // 서버가 rank를 안 실어 보내도 목록 순서가 곧 순위다.
        rankingBox.addView(sectionTitle("상위 랭킹"))
        ranking.take(3).forEachIndexed { index, character ->
            rankingBox.addView(sharedCard(
                character,
                rankBadge = character.rank ?: (index + 1),
                emphasized = true,
                showShareCount = true,
                previewPixel = if (index == 0) 4 else 3,
            ))
        }
        val rest = ranking.drop(3)
        if (rest.isNotEmpty()) {
            rankingBox.addView(sectionTitle(
                "4위부터 ${3 + rest.size}위까지",
            ))
            rest.forEachIndexed { index, character ->
                rankingBox.addView(sharedCard(
                    character,
                    rankBadge = character.rank ?: (index + 4),
                    showShareCount = true,
                ))
            }
        }
    }

    // ---------- 내 캐릭터 탭 ----------

    private fun renderMy(error: Boolean = false) {
        myBox.removeAllViews()
        val applied = Prefs.appliedCustom(this)

        val appliedCard = cardBox(UiTheme.CARD_CREAM)
        appliedCard.addView(sectionTitle("지금 쓰는 캐릭터", topPad = 0))
        if (applied != null) {
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
            }
            row.addView(customPreview(applied.art, pixel = 3))
            val col = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(dp(14), 0, 0, 0)
            }
            col.addView(TextView(this).apply {
                text = applied.art.name
                textSize = 17f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                setTextColor(UiTheme.TEXT)
            })
            col.addView(mutedText(
                if (applied.source == "mine") "내가 만든 캐릭터"
                else "공유 캐릭터 적용 중",
            ))
            row.addView(
                col,
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
            )
            appliedCard.addView(row)
            val presetBtn = Button(this).apply {
                text = "프리셋 캐릭터로 돌아가기"
                setOnClickListener { backToPreset() }
            }
            styleSoft(presetBtn)
            appliedCard.addView(
                presetBtn,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { setMargins(0, dp(8), 0, dp(4)) },
            )
        } else {
            appliedCard.addView(mutedText(
                "프리셋 캐릭터(${PixelData.variantLabels[Prefs.myVariant(this)] ?: ""})를 쓰고 있어요.",
                14f,
            ))
        }
        val createBtn = Button(this).apply {
            text = "도트 캐릭터 만들기"
            setOnClickListener {
                startActivityForResult(
                    CharacterEditorActivity.newIntent(this@CharacterShareActivity),
                    REQUEST_EDITOR,
                )
            }
        }
        stylePrimary(createBtn)
        appliedCard.addView(
            createBtn,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(0, dp(8), 0, dp(4)) },
        )
        myBox.addView(appliedCard)

        if (Auth.loadUser(this) == null) {
            myBox.addView(loginNoticeCard())
            return
        }
        if (error && myCopies.isEmpty() && favorites.isEmpty() && myShared.isEmpty()) {
            myBox.addView(mutedText(
                "목록을 불러오지 못했어요. 연결을 확인하고 다시 열어 주세요.",
                14f,
            ))
            return
        }

        myBox.addView(sectionTitle("내가 만든 캐릭터"))
        if (myCopies.isEmpty()) {
            myBox.addView(emptyText(
                if (loadingMy) "불러오는 중이에요…"
                else "아직 만든 캐릭터가 없어요.",
            ))
        } else {
            myCopies.forEach { character -> myBox.addView(myCopyCard(character)) }
        }

        myBox.addView(sectionTitle("즐겨찾기"))
        if (favorites.isEmpty()) {
            myBox.addView(emptyText(
                "공유 탭에서 마음에 드는 캐릭터를 즐겨찾기해 보세요.",
            ))
        } else {
            favorites.forEach { character ->
                myBox.addView(sharedCard(character, rankBadge = character.rank))
            }
        }

        myBox.addView(sectionTitle("내가 공유한 캐릭터"))
        if (myShared.isEmpty()) {
            myBox.addView(emptyText(
                "공유판에 등록한 캐릭터가 없어요. 등록하면 심사를 거쳐 공개돼요.",
            ))
        } else {
            myShared.forEach { character -> myBox.addView(mySharedCard(character)) }
        }
    }

    // ---------- 카드 ----------

    private fun sectionTitle(text: String, topPad: Int = 8): TextView =
        TextView(this).apply {
            this.text = text
            textSize = 16f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(UiTheme.TEXT)
            setPadding(0, dp(topPad), 0, dp(8))
        }

    private fun emptyText(text: String): TextView =
        mutedText(text, 14f).apply { setPadding(0, dp(2), 0, dp(12)) }

    private fun loginNoticeCard(): LinearLayout {
        val card = cardBox()
        card.addView(TextView(this).apply {
            text = "로그인하면 공유 캐릭터를 보고 적용할 수 있어요."
            textSize = 15f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(UiTheme.TEXT)
        })
        card.addView(mutedText(
            "프로필 탭에서 로그인해 주세요. 도트 그림은 로그인 없이도 그려서 임시 저장할 수 있어요.",
            13f,
        ).apply { setPadding(0, dp(8), 0, 0) })
        // 탭 행 아래 첫 카드로 놓일 때도 간격이 8dp 이상 되게 한다.
        card.layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { setMargins(0, dp(4), 0, dp(8)) }
        return card
    }

    /** 캐릭터 머리 행: 미리보기 + 이름/부제. */
    private fun characterHeader(
        art: CustomCharacterArt,
        title: String,
        sub: String,
        rankBadge: Int? = null,
        previewPixel: Int = 3,
    ): LinearLayout {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, 0, 0, dp(4))
        }
        row.addView(customPreview(art, pixel = previewPixel))
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), 0, 0, 0)
        }
        val titleRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        if (rankBadge != null) {
            titleRow.addView(TextView(this).apply {
                text = "${rankBadge}위"
                textSize = 13f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                setTextColor(UiTheme.ON_SELECTED)
                gravity = Gravity.CENTER
                setPadding(dp(8), dp(2), dp(8), dp(2))
                background = android.graphics.drawable.GradientDrawable().apply {
                    cornerRadius = dp(999).toFloat()
                    setColor(
                        when (rankBadge) {
                            1 -> 0xFFC79A2E.toInt()
                            2 -> UiTheme.MUTED
                            3 -> 0xFFB5762F.toInt()
                            else -> UiTheme.SELECTED
                        },
                    )
                }
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { setMargins(0, 0, dp(8), 0) }
            })
        }
        titleRow.addView(
            TextView(this).apply {
                text = title
                textSize = 16f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                setTextColor(UiTheme.TEXT)
                setSingleLine(false)
                ellipsize = null
                breakStrategy = android.text.Layout.BREAK_STRATEGY_SIMPLE
            },
            // 배지 옆 남은 너비 안에서 줄바꿈한다(긴 캐릭터 이름).
            LinearLayout.LayoutParams(
                0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f,
            ),
        )
        col.addView(titleRow)
        col.addView(mutedText(sub).apply { setPadding(0, dp(4), 0, 0) })
        row.addView(
            col,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        return row
    }

    private fun iconButton(
        icon: LineIcon,
        label: String,
        selected: Boolean,
        onClick: () -> Unit,
    ): Button = Button(this).apply {
        text = label
        setCompoundDrawablesWithIntrinsicBounds(
            LineIconDrawable(
                icon,
                if (selected) UiTheme.ON_SELECTED else UiTheme.ACCENT,
                dp(18),
            ),
            null, null, null,
        )
        compoundDrawablePadding = dp(6)
        setOnClickListener { onClick() }
        styleChip(this, selected)
    }

    /** 공유 캐릭터 카드(공유·랭킹 탭·즐겨찾기 공용). */
    private fun sharedCard(
        character: SharedCharacter,
        rankBadge: Int?,
        emphasized: Boolean = false,
        showShareCount: Boolean = false,
        previewPixel: Int = 3,
    ): LinearLayout {
        val card = cardBox(
            if (emphasized) UiTheme.CARD_LAVENDER else UiTheme.CARD,
        )
        val applied = Prefs.appliedCustom(this)
        val isApplied = applied?.source == "shared" && applied.id == character.id
        card.addView(characterHeader(
            art = character.art,
            title = character.art.name,
            sub = "${character.authorName} 님" +
                (if (character.mine) " · 내가 올린 캐릭터" else "") +
                " · 좋아요 ${character.likeCount}" +
                (if (showShareCount) " · 공유 ${character.shareCount}" else "") +
                " · 즐겨찾기 ${character.favoriteCount}" +
                (if (isApplied) " · 적용 중" else ""),
            rankBadge = rankBadge,
            previewPixel = previewPixel,
        ))
        val likeBtn = iconButton(
            LineIcon.HEART,
            "좋아요 ${character.likeCount}",
            character.liked,
        ) { toggleLike(character) }
        val favBtn = iconButton(
            LineIcon.STAR,
            if (character.favorited) "즐겨찾기 중" else "즐겨찾기",
            character.favorited,
        ) { toggleFavorite(character) }
        card.addView(buttonRow(likeBtn, favBtn))

        val applyBtn = Button(this).apply {
            text = if (isApplied) "적용 중" else "적용하기"
            isEnabled = !isApplied
            alpha = if (isApplied) 0.55f else 1f
            setOnClickListener { applyShared(character) }
        }
        styleSoft(applyBtn)
        val editBtn = Button(this).apply {
            text = "수정해서 쓰기"
            setOnClickListener {
                startActivityForResult(
                    CharacterEditorActivity.copyIntent(
                        this@CharacterShareActivity, character,
                    ),
                    REQUEST_EDITOR,
                )
            }
        }
        styleSoft(editBtn)
        if (character.mine) {
            card.addView(buttonRow(applyBtn, editBtn))
        } else {
            val reportBtn = Button(this).apply {
                text = "신고"
                setCompoundDrawablesWithIntrinsicBounds(
                    LineIconDrawable(LineIcon.FLAG, UiTheme.DANGER_TEXT, dp(18)),
                    null, null, null,
                )
                compoundDrawablePadding = dp(6)
                setOnClickListener { reportDialog(character) }
            }
            styleSoft(reportBtn)
            reportBtn.setTextColor(UiTheme.DANGER_TEXT)
            card.addView(buttonRow(applyBtn, editBtn, reportBtn))
        }
        return card
    }

    /** 내 복사본 카드. */
    private fun myCopyCard(character: MyCustomCharacter): LinearLayout {
        val card = cardBox()
        val applied = Prefs.appliedCustom(this)
        val isApplied = applied?.source == "mine" && applied.id == character.id
        card.addView(characterHeader(
            art = character.art,
            title = character.art.name,
            sub = "${character.art.size}×${character.art.size} 도트" +
                (if (character.sourceSharedCharacterId != null) {
                    " · 공유 캐릭터를 수정한 복사본"
                } else {
                    ""
                }) +
                (if (isApplied) " · 적용 중" else ""),
        ))
        val applyBtn = Button(this).apply {
            text = if (isApplied) "적용 중" else "적용하기"
            isEnabled = !isApplied
            alpha = if (isApplied) 0.55f else 1f
            setOnClickListener { applyMine(character) }
        }
        styleSoft(applyBtn)
        val editBtn = Button(this).apply {
            text = "수정"
            setOnClickListener {
                startActivityForResult(
                    CharacterEditorActivity.editMineIntent(
                        this@CharacterShareActivity, character,
                    ),
                    REQUEST_EDITOR,
                )
            }
        }
        styleSoft(editBtn)
        val deleteBtn = Button(this).apply {
            text = "삭제"
            setOnClickListener {
                confirmDialog(
                    "이 캐릭터를 삭제할까요?",
                    if (isApplied) {
                        "적용 중인 캐릭터라 삭제하면 프리셋 캐릭터로 돌아가요."
                    } else {
                        "삭제하면 되돌릴 수 없어요."
                    },
                ) { deleteMine(character) }
            }
        }
        styleSoft(deleteBtn)
        deleteBtn.setTextColor(UiTheme.DANGER_TEXT)
        card.addView(buttonRow(applyBtn, editBtn, deleteBtn))
        return card
    }

    /** 내가 공유한 캐릭터 카드(심사 상태 표시). */
    private fun mySharedCard(character: SharedCharacter): LinearLayout {
        val card = cardBox()
        val status = character.status
        card.addView(characterHeader(
            art = character.art,
            title = character.art.name,
            sub = CustomCharacterLogic.statusLabel(status) +
                " · 좋아요 ${character.likeCount} · 즐겨찾기 ${character.favoriteCount}",
        ))
        character.moderationNote?.let { note ->
            card.addView(mutedText(note, 13f).apply {
                setPadding(0, dp(8), 0, 0)
                setTextColor(UiTheme.DANGER_TEXT)
            })
        }
        if (status == "pending_review") {
            card.addView(mutedText(
                "심사 중에는 다른 사람에게 보이지 않아요. 승인되면 공유 탭에 공개돼요.",
                13f,
            ).apply { setPadding(0, dp(8), 0, 0) })
        }
        val buttons = mutableListOf<Button>()
        if (status == "visible") {
            val applied = Prefs.appliedCustom(this)
            val isApplied = applied?.source == "shared" && applied.id == character.id
            buttons.add(Button(this).apply {
                text = if (isApplied) "적용 중" else "적용하기"
                isEnabled = !isApplied
                alpha = if (isApplied) 0.55f else 1f
                setOnClickListener { applyShared(character) }
                styleSoft(this)
            })
        }
        buttons.add(Button(this).apply {
            text = "삭제"
            setOnClickListener {
                confirmDialog(
                    "공유 캐릭터를 삭제할까요?",
                    "삭제하면 공유 탭에서 사라지고, 적용 중인 사람들도 " +
                        "프리셋 캐릭터로 돌아가요.",
                ) { deleteShared(character) }
            }
            styleSoft(this)
            setTextColor(UiTheme.DANGER_TEXT)
        })
        card.addView(buttonRow(*buttons.toTypedArray()))
        return card
    }

    // ---------- 액션 ----------

    private fun toggleLike(character: SharedCharacter) {
        if (!pendingIds.add("like:${character.id}")) return
        val before = character
        updateSharedEverywhere(character.id) {
            it.copy(
                liked = !it.liked,
                likeCount = (it.likeCount + if (it.liked) -1 else 1)
                    .coerceAtLeast(0),
            )
        }
        renderAll()
        Thread {
            try {
                val (liked, count) = Auth.toggleSharedLike(this, character.id)
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    pendingIds.remove("like:${character.id}")
                    updateSharedEverywhere(character.id) {
                        it.copy(liked = liked, likeCount = count)
                    }
                    renderAll()
                }
            } catch (e: Exception) {
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    pendingIds.remove("like:${character.id}")
                    updateSharedEverywhere(character.id) {
                        it.copy(liked = before.liked, likeCount = before.likeCount)
                    }
                    renderAll()
                    toast("좋아요를 반영하지 못했어요")
                }
            }
        }.start()
    }

    private fun toggleFavorite(character: SharedCharacter) {
        if (!pendingIds.add("fav:${character.id}")) return
        val before = character
        updateSharedEverywhere(character.id) {
            it.copy(
                favorited = !it.favorited,
                favoriteCount = (it.favoriteCount + if (it.favorited) -1 else 1)
                    .coerceAtLeast(0),
            )
        }
        // 즐겨찾기 목록에도 즉시 반영한다.
        favorites = if (before.favorited) {
            favorites.filterNot { it.id == character.id }
        } else if (favorites.any { it.id == character.id }) {
            favorites
        } else {
            listOf(
                character.copy(
                    favorited = true,
                    favoriteCount = character.favoriteCount + 1,
                ),
            ) + favorites
        }
        renderAll()
        Thread {
            try {
                val (favorited, count) =
                    Auth.toggleSharedFavorite(this, character.id)
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    pendingIds.remove("fav:${character.id}")
                    updateSharedEverywhere(character.id) {
                        it.copy(favorited = favorited, favoriteCount = count)
                    }
                    if (!favorited) {
                        favorites = favorites.filterNot { it.id == character.id }
                    }
                    renderAll()
                    toast(if (favorited) "즐겨찾기에 넣었어요" else "즐겨찾기를 풀었어요")
                }
            } catch (e: Auth.ApiException) {
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    pendingIds.remove("fav:${character.id}")
                    rollbackFavorite(before)
                    toast(Auth.errorMessage(e.code))
                }
            } catch (e: Exception) {
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    pendingIds.remove("fav:${character.id}")
                    rollbackFavorite(before)
                    toast("즐겨찾기를 반영하지 못했어요")
                }
            }
        }.start()
    }

    private fun rollbackFavorite(before: SharedCharacter) {
        updateSharedEverywhere(before.id) {
            it.copy(
                favorited = before.favorited,
                favoriteCount = before.favoriteCount,
            )
        }
        favorites = if (before.favorited) {
            if (favorites.any { it.id == before.id }) favorites
            else listOf(before) + favorites
        } else {
            favorites.filterNot { it.id == before.id }
        }
        renderAll()
    }

    private fun applyShared(character: SharedCharacter) {
        if (!pendingIds.add("apply:${character.id}")) return
        Thread {
            try {
                val applied = Auth.applyCustomCharacter(this, "shared", character.id)
                Prefs.setAppliedCustom(this, applied)
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    pendingIds.remove("apply:${character.id}")
                    toast("${character.art.name} 캐릭터를 적용했어요")
                    refreshOverlay()
                    renderAll()
                }
            } catch (e: Auth.ApiException) {
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    pendingIds.remove("apply:${character.id}")
                    toast(
                        if (e.code == "not_found") {
                            "숨겨졌거나 지워진 캐릭터라 적용할 수 없어요"
                        } else {
                            Auth.errorMessage(e.code)
                        },
                    )
                    loadShare(reset = true)
                    loadMy()
                }
            } catch (e: Exception) {
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    pendingIds.remove("apply:${character.id}")
                    toast("네트워크 문제가 생겼어요")
                }
            }
        }.start()
    }

    private fun applyMine(character: MyCustomCharacter) {
        if (!pendingIds.add("apply:${character.id}")) return
        Thread {
            try {
                val applied = Auth.applyCustomCharacter(this, "mine", character.id)
                Prefs.setAppliedCustom(this, applied)
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    pendingIds.remove("apply:${character.id}")
                    toast("${character.art.name} 캐릭터를 적용했어요")
                    refreshOverlay()
                    renderAll()
                }
            } catch (e: Exception) {
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    pendingIds.remove("apply:${character.id}")
                    toast("네트워크 문제가 생겼어요")
                }
            }
        }.start()
    }

    private fun backToPreset() {
        if (!pendingIds.add("preset")) return
        Thread {
            try {
                if (Auth.loadUser(this) != null) {
                    Auth.updateMyCharacter(
                        this, Prefs.myVariant(this), Prefs.myBodyColor(this),
                    )
                }
                Prefs.setAppliedCustom(this, null)
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    pendingIds.remove("preset")
                    toast("프리셋 캐릭터로 돌아왔어요")
                    refreshOverlay()
                    renderAll()
                }
            } catch (e: Exception) {
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    pendingIds.remove("preset")
                    toast("네트워크 문제가 생겼어요. 잠시 뒤 다시 해주세요")
                }
            }
        }.start()
    }

    private fun deleteMine(character: MyCustomCharacter) {
        Thread {
            try {
                Auth.deleteMyCustomCharacter(this, character.id)
                val applied = Prefs.appliedCustom(this)
                if (applied?.source == "mine" && applied.id == character.id) {
                    Prefs.setAppliedCustom(this, null)
                }
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    myCopies = myCopies.filterNot { it.id == character.id }
                    toast("삭제했어요")
                    refreshOverlay()
                    renderAll()
                }
            } catch (e: Exception) {
                runOnUiThread {
                    if (!destroyed) toast("삭제하지 못했어요")
                }
            }
        }.start()
    }

    private fun deleteShared(character: SharedCharacter) {
        Thread {
            try {
                Auth.deleteSharedCharacter(this, character.id)
                val applied = Prefs.appliedCustom(this)
                if (applied?.source == "shared" && applied.id == character.id) {
                    Prefs.setAppliedCustom(this, null)
                }
                runOnUiThread {
                    if (destroyed) return@runOnUiThread
                    myShared = myShared.filterNot { it.id == character.id }
                    sharedList = sharedList.filterNot { it.id == character.id }
                    ranking = ranking.filterNot { it.id == character.id }
                    favorites = favorites.filterNot { it.id == character.id }
                    toast("삭제했어요")
                    refreshOverlay()
                    renderAll()
                }
            } catch (e: Exception) {
                runOnUiThread {
                    if (!destroyed) toast("삭제하지 못했어요")
                }
            }
        }.start()
    }

    private fun reportDialog(character: SharedCharacter) {
        val reasons = arrayOf(
            "성적·부적절한 그림",
            "혐오·차별 표현",
            "잔혹한 그림",
            "욕설·사칭·광고",
            "기타",
        )
        var selected = 0
        AlertDialog.Builder(this, UiTheme.dialogThemeRes())
            .setTitle("이 캐릭터를 신고할까요?")
            .setSingleChoiceItems(reasons, 0) { _, which -> selected = which }
            .setPositiveButton("신고하기") { _, _ ->
                Thread {
                    try {
                        Auth.reportSharedCharacter(
                            this, character.id, reasons[selected],
                        )
                        runOnUiThread {
                            if (!destroyed) {
                                toast("신고했어요. 확인 후 조치할게요")
                            }
                        }
                    } catch (e: Auth.ApiException) {
                        runOnUiThread {
                            if (!destroyed) toast(Auth.errorMessage(e.code))
                        }
                    } catch (e: Exception) {
                        runOnUiThread {
                            if (!destroyed) toast("신고하지 못했어요")
                        }
                    }
                }.start()
            }
            .setNegativeButton("취소", null)
            .show()
    }

    private fun confirmDialog(title: String, message: String, action: () -> Unit) {
        AlertDialog.Builder(this, UiTheme.dialogThemeRes())
            .setTitle(title)
            .setMessage(message)
            .setPositiveButton("삭제") { _, _ -> action() }
            .setNegativeButton("취소", null)
            .show()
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
        const val EXTRA_TAB = "tab"
        const val TAB_SHARE = 0
        const val TAB_RANKING = 1
        const val TAB_MY = 2
        private const val REQUEST_EDITOR = 41

        fun intent(context: Context, tab: Int = TAB_SHARE): Intent =
            Intent(context, CharacterShareActivity::class.java)
                .putExtra(EXTRA_TAB, tab.coerceIn(TAB_SHARE, TAB_MY))
    }
}
