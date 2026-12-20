package com.morakmorak.overlay

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.MediaController
import android.widget.TextView
import android.widget.Toast
import android.widget.VideoView
import java.io.File

/**
 * 사진·영상 크게 보기. 기록 탭 썸네일이나 말풍선 미리보기를 누르면
 * 외부 앱으로 나가지 않고 여기서 바로 본다.
 *
 * 원본은 인증 다운로드 캐시([AttachmentCache])를 그대로 쓴다.
 * 사진은 화면 크기에 맞춰 샘플링 디코딩하고, 영상은 VideoView로
 * 앱 안에서 재생한다. 재생이 안 되는 영상은 외부 앱 열기로 넘긴다.
 * 하단 메뉴바(카카오톡식)로 다운로드(갤러리 저장)·복사·공유가 된다.
 * PDF·txt는 이 화면을 쓰지 않는다(메뉴 다이얼로그로 간다).
 */
class AttachmentViewerActivity : Activity() {

    private var meta: AttachmentMeta? = null
    private var videoView: VideoView? = null
    private var statusView: TextView? = null
    private var topBar: LinearLayout? = null
    private var bottomBar: LinearLayout? = null
    private var rootLayout: FrameLayout? = null

    /** 다운로드가 끝나 메뉴를 쓸 수 있게 된 캐시 파일. */
    private var downloadedFile: File? = null

    /** 저장·복사가 진행 중인지(중복 탭 방지). */
    private var actionBusy: Boolean = false

    /** 권한을 받은 뒤 이어서 할 동작(API 28 이하 저장). */
    private var pendingAction: AttachmentActionLogic.Action? = null

    private var resumePositionMs: Int = 0
    private var wasPlaying: Boolean = false
    private var destroyed: Boolean = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val parsed = AttachmentIntentExtras.parse(intent)
        if (parsed == null || !AttachmentLogic.hasPreview(parsed.mimeType)) {
            finish()
            return
        }
        meta = parsed
        resumePositionMs = savedInstanceState?.getInt(KEY_POSITION, 0) ?: 0
        setContentView(buildLayout(parsed))
        load(parsed)
    }

    private fun buildLayout(meta: AttachmentMeta): FrameLayout {
        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
        }
        rootLayout = root
        val status = TextView(this).apply {
            text = if (AttachmentLogic.isVideo(meta.mimeType)) {
                "영상을 받는 중…"
            } else {
                "사진을 받는 중…"
            }
            textSize = 15f
            setTextColor(0xFFE4DAD0.toInt())
            gravity = Gravity.CENTER
        }
        statusView = status
        root.addView(
            status,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER,
            ),
        )
        // 위쪽 바: 파일 이름 + 닫기(선 아이콘). 사진을 누르면 숨겼다 보였다 한다.
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(10), dp(8), dp(10))
            setBackgroundColor(0x66000000)
            addView(
                TextView(this@AttachmentViewerActivity).apply {
                    // 긴 파일명도 …로 자르지 않고 줄바꿈한다(바가 함께 늘어난다).
                    text = meta.fileName
                    textSize = 14f
                    setSingleLine(false)
                    ellipsize = null
                    breakStrategy = android.text.Layout.BREAK_STRATEGY_SIMPLE
                    setTextColor(Color.WHITE)
                },
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
            )
            addView(
                LineIconView(this@AttachmentViewerActivity, LineIcon.CLOSE, Color.WHITE)
                    .apply {
                        contentDescription = "닫기"
                        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
                        isClickable = true
                        isFocusable = true
                        setPadding(dp(10), dp(10), dp(10), dp(10))
                        setOnClickListener { finish() }
                    },
                LinearLayout.LayoutParams(dp(44), dp(44)),
            )
        }
        topBar = bar
        root.addView(
            bar,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP,
            ),
        )
        // 아래쪽 메뉴바: 다운로드·복사·공유. 파일이 준비되기 전에는 흐리게 둔다.
        val menu = buildBottomBar(meta)
        bottomBar = menu
        root.addView(
            menu,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                dp(BOTTOM_BAR_HEIGHT_DP),
                Gravity.BOTTOM,
            ),
        )
        setMenuEnabled(false)
        return root
    }

    /** 하단 메뉴바 한 줄. 항목마다 선 아이콘 + 이름, 너비는 똑같이 나눈다. */
    private fun buildBottomBar(meta: AttachmentMeta): LinearLayout =
        LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(0xB3000000.toInt())
            AttachmentActionLogic.viewerActions(meta.mimeType)
                .forEach { action ->
                    addView(
                        menuItem(meta, action),
                        LinearLayout.LayoutParams(
                            0, LinearLayout.LayoutParams.MATCH_PARENT, 1f,
                        ),
                    )
                }
        }

    private fun menuItem(
        meta: AttachmentMeta,
        action: AttachmentActionLogic.Action,
    ): LinearLayout {
        val icon = when (action) {
            AttachmentActionLogic.Action.DOWNLOAD -> LineIcon.DOWNLOAD
            AttachmentActionLogic.Action.COPY -> LineIcon.COPY
            AttachmentActionLogic.Action.SHARE -> LineIcon.SHARE
            AttachmentActionLogic.Action.OPEN -> LineIcon.EYE
        }
        val label = AttachmentActionLogic.labelFor(action)
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            isClickable = true
            isFocusable = true
            contentDescription = "${meta.fileName} $label"
            addView(
                LineIconView(this@AttachmentViewerActivity, icon, Color.WHITE),
                LinearLayout.LayoutParams(dp(24), dp(24)),
            )
            addView(TextView(this@AttachmentViewerActivity).apply {
                text = label
                textSize = 12f
                gravity = Gravity.CENTER
                setSingleLine(false)
                ellipsize = null
                breakStrategy = android.text.Layout.BREAK_STRATEGY_SIMPLE
                setTextColor(Color.WHITE)
                setPadding(0, dp(3), 0, dp(2))
            })
            setOnClickListener { onMenuAction(action) }
        }
    }

    /** 파일 준비 전·동작 진행 중에는 메뉴를 흐리게 하고 탭을 막는다. */
    private fun setMenuEnabled(enabled: Boolean) {
        val menu = bottomBar ?: return
        menu.alpha = if (enabled) 1f else 0.4f
        for (i in 0 until menu.childCount) {
            menu.getChildAt(i).isEnabled = enabled
        }
    }

    private fun onMenuAction(action: AttachmentActionLogic.Action) {
        val current = meta ?: return
        val file = downloadedFile ?: return
        if (actionBusy) return
        when (action) {
            AttachmentActionLogic.Action.SHARE -> {
                if (!AttachmentActions.share(this, current, file)) {
                    toast("공유할 앱이 없어요")
                }
            }
            AttachmentActionLogic.Action.DOWNLOAD,
            AttachmentActionLogic.Action.COPY -> runSaveOrCopy(current, file, action)
            // 뷰어 메뉴에는 열기가 없다(viewerActions가 보장).
            AttachmentActionLogic.Action.OPEN -> Unit
        }
    }

    /**
     * 다운로드·복사 실행(백그라운드). API 28 이하에서 저장 권한이
     * 없으면 권한을 받고 [onRequestPermissionsResult]에서 이어간다.
     */
    private fun runSaveOrCopy(
        meta: AttachmentMeta,
        file: File,
        action: AttachmentActionLogic.Action,
    ) {
        actionBusy = true
        setMenuEnabled(false)
        Thread {
            when (action) {
                AttachmentActionLogic.Action.DOWNLOAD -> {
                    val result = AttachmentActions.saveToDevice(this, meta, file)
                    runOnUiThread { onSaveResult(meta, result) }
                }
                AttachmentActionLogic.Action.COPY -> {
                    val result = AttachmentActions.copyToClipboard(this, meta, file)
                    runOnUiThread { onCopyResult(meta, result) }
                }
                else -> runOnUiThread {
                    actionBusy = false
                    setMenuEnabled(downloadedFile != null)
                }
            }
        }.start()
    }

    private fun onSaveResult(
        meta: AttachmentMeta,
        result: AttachmentActions.SaveResult,
    ) {
        actionBusy = false
        if (destroyed || isFinishing) return
        setMenuEnabled(true)
        when (result) {
            is AttachmentActions.SaveResult.Saved -> toast(
                if (result.alreadyExisted) {
                    "이미 ${AttachmentActionLogic.savedLocationLabel(meta.mimeType)}에 있어요"
                } else {
                    "${AttachmentActionLogic.savedLocationLabel(meta.mimeType)}에 저장했어요"
                },
            )
            AttachmentActions.SaveResult.NeedsPermission ->
                requestStoragePermission(AttachmentActionLogic.Action.DOWNLOAD)
            AttachmentActions.SaveResult.Failed ->
                toast("저장하지 못했어요. 다시 해주세요")
        }
    }

    private fun onCopyResult(
        meta: AttachmentMeta,
        result: AttachmentActions.CopyResult,
    ) {
        actionBusy = false
        if (destroyed || isFinishing) return
        setMenuEnabled(true)
        when {
            result.copied -> toast(
                if (result.savedToGallery) {
                    // API 26·27은 갤러리 URI를 복사하므로 저장 사실도 알린다.
                    "복사했어요. 갤러리에도 저장했어요"
                } else {
                    "복사했어요"
                },
            )
            result.needsPermission ->
                requestStoragePermission(AttachmentActionLogic.Action.COPY)
            else -> toast("복사하지 못했어요. 다시 해주세요")
        }
    }

    private fun requestStoragePermission(action: AttachmentActionLogic.Action) {
        pendingAction = action
        requestPermissions(
            arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE),
            REQUEST_STORAGE,
        )
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != REQUEST_STORAGE) return
        val action = pendingAction
        pendingAction = null
        val current = meta
        val file = downloadedFile
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED &&
            action != null && current != null && file != null
        ) {
            runSaveOrCopy(current, file, action)
        } else {
            toast("저장 권한이 있어야 다운로드할 수 있어요")
        }
    }

    private fun load(meta: AttachmentMeta) {
        if (Auth.loadUser(this) == null) {
            showError("로그인해야 파일을 열 수 있어요")
            return
        }
        Thread {
            try {
                val file = AttachmentCache.ensureDownloaded(this, meta)
                runOnUiThread {
                    if (destroyed || isFinishing) return@runOnUiThread
                    downloadedFile = file
                    setMenuEnabled(true)
                    if (AttachmentLogic.isVideo(meta.mimeType)) {
                        showVideo(file)
                    } else {
                        showImage(file, meta)
                    }
                }
            } catch (e: Auth.ApiException) {
                runOnUiThread {
                    if (!destroyed) showError(Auth.errorMessage(e.code))
                }
            } catch (e: Exception) {
                runOnUiThread {
                    if (!destroyed) {
                        showError("파일을 받지 못했어요. 네트워크를 확인해 주세요")
                    }
                }
            }
        }.start()
    }

    private fun showImage(file: File, meta: AttachmentMeta) {
        Thread {
            val bitmap = AttachmentThumbnails.decodeImage(
                file, AttachmentPreviewLogic.FULL_MAX_DIM_PX,
            )
            runOnUiThread {
                if (destroyed || isFinishing) return@runOnUiThread
                if (bitmap == null) {
                    showError("사진을 열지 못했어요")
                    return@runOnUiThread
                }
                statusView?.visibility = View.GONE
                val image = ImageView(this).apply {
                    setImageBitmap(bitmap)
                    scaleType = ImageView.ScaleType.FIT_CENTER
                    contentDescription = "${meta.fileName} 크게 보기"
                    setOnClickListener { toggleBars() }
                }
                addMediaView(image, bottomMarginDp = 0)
            }
        }.start()
    }

    private fun showVideo(file: File) {
        statusView?.visibility = View.GONE
        val video = VideoView(this)
        videoView = video
        val controller = MediaController(this)
        controller.setAnchorView(video)
        video.setMediaController(controller)
        video.setVideoPath(file.absolutePath)
        video.setOnPreparedListener { player ->
            if (resumePositionMs > 0) video.seekTo(resumePositionMs)
            player.setOnVideoSizeChangedListener { _, _, _ -> }
            video.start()
            controller.show(2500)
        }
        video.setOnCompletionListener {
            resumePositionMs = 0
            video.seekTo(0)
            controller.show(0)
        }
        video.setOnErrorListener { _, _, _ ->
            // 코덱이 안 맞는 영상은 기존 방식(외부 앱)으로 넘긴다.
            Toast.makeText(
                this, "이 기기에서 바로 재생이 안 돼 다른 앱으로 열게요",
                Toast.LENGTH_LONG,
            ).show()
            openExternally(file)
            true
        }
        // 재생 컨트롤이 하단 메뉴바에 겹치지 않게 메뉴 높이만큼 비운다.
        addMediaView(video, bottomMarginDp = BOTTOM_BAR_HEIGHT_DP)
    }

    private fun addMediaView(view: View, bottomMarginDp: Int) {
        val root = rootLayout ?: return
        val params = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT,
            FrameLayout.LayoutParams.MATCH_PARENT,
            Gravity.CENTER,
        ).apply { bottomMargin = dp(bottomMarginDp) }
        root.addView(view, 0, params)
    }

    /** 사진을 누르면 위·아래 바를 함께 숨겼다 보였다 한다(영상은 항상 표시). */
    private fun toggleBars() {
        val next = if (topBar?.visibility == View.VISIBLE) {
            View.GONE
        } else {
            View.VISIBLE
        }
        topBar?.visibility = next
        bottomBar?.visibility = next
    }

    private fun showError(message: String) {
        setMenuEnabled(false)
        statusView?.apply {
            text = message
            visibility = View.VISIBLE
            setPadding(dp(24), dp(12), dp(24), dp(12))
            background = GradientDrawable().apply {
                cornerRadius = dp(14).toFloat()
                setColor(0xFF2A2521.toInt())
            }
            setOnClickListener { finish() }
        }
    }

    /** 재생 불가 영상의 외부 앱 열기. 캐시 파일을 ApkProvider로 건넨다. */
    private fun openExternally(file: File) {
        val current = meta ?: return
        if (!AttachmentActions.openExternally(this, current, file)) {
            Toast.makeText(this, "이 파일을 여는 앱이 없어요", Toast.LENGTH_LONG).show()
        }
        finish()
    }

    private fun toast(message: String) =
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()

    override fun onPause() {
        super.onPause()
        videoView?.let { video ->
            wasPlaying = video.isPlaying
            resumePositionMs = video.currentPosition
            if (wasPlaying) video.pause()
        }
    }

    override fun onResume() {
        super.onResume()
        if (wasPlaying) videoView?.start()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putInt(
            KEY_POSITION,
            videoView?.currentPosition ?: resumePositionMs,
        )
    }

    override fun onDestroy() {
        destroyed = true
        videoView?.stopPlayback()
        videoView = null
        super.onDestroy()
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    companion object {
        private const val KEY_POSITION = "videoPositionMs"
        private const val REQUEST_STORAGE = 4103

        /** 하단 메뉴바 높이(dp). 영상 컨트롤을 이만큼 위로 비운다. */
        private const val BOTTOM_BAR_HEIGHT_DP = 64

        /** 오버레이 서비스에서 띄울 인텐트. 파일 경로는 넘기지 않는다. */
        fun intentFor(ctx: Context, meta: AttachmentMeta): Intent =
            AttachmentIntentExtras.put(
                Intent(ctx, AttachmentViewerActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                meta,
            )
    }
}
