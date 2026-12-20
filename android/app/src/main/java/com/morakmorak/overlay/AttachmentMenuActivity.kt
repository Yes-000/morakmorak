package com.morakmorak.overlay

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast

/**
 * PDF·txt 첨부를 눌렀을 때 뜨는 메뉴 다이얼로그(카카오톡식).
 * 열기(기존 외부 앱 방식)·다운로드(다운로드 폴더 저장)·공유를 고른다.
 *
 * 오버레이 서비스는 다이얼로그·권한 요청을 할 수 없어 투명 액티비티가
 * 맡는다([FilePickerActivity]와 같은 패턴). 사진·영상은 이 메뉴를 쓰지
 * 않고 크게 보기([AttachmentViewerActivity]) 하단 메뉴로 간다.
 */
class AttachmentMenuActivity : Activity() {

    private var meta: AttachmentMeta? = null
    private var dialog: AlertDialog? = null
    private var busy: Boolean = false
    private var destroyed: Boolean = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val parsed = AttachmentIntentExtras.parse(intent)
        if (parsed == null ||
            AttachmentActionLogic.fileMenuActions(parsed.mimeType).isEmpty()
        ) {
            finish()
            return
        }
        if (Auth.loadUser(this) == null) {
            toast("로그인해야 파일을 열 수 있어요")
            finish()
            return
        }
        meta = parsed
        showMenu(parsed)
    }

    private fun showMenu(meta: AttachmentMeta) {
        if (destroyed || isFinishing) return
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(8), dp(16), dp(8), dp(14))
            addView(TextView(this@AttachmentMenuActivity).apply {
                // 긴 파일명도 …로 자르지 않고 전부 줄바꿈해 보여준다.
                text = meta.fileName
                textSize = 16f
                setSingleLine(false)
                ellipsize = null
                breakStrategy = android.text.Layout.BREAK_STRATEGY_SIMPLE
                setTextColor(0xFF33302B.toInt())
                setPadding(dp(16), 0, dp(16), dp(2))
            })
            addView(TextView(this@AttachmentMenuActivity).apply {
                text = listOf(
                    AttachmentLogic.labelFor(meta.mimeType),
                    if (meta.sizeBytes > 0L) {
                        AttachmentLogic.formatSize(meta.sizeBytes)
                    } else {
                        null
                    },
                ).filterNotNull().joinToString(" · ")
                textSize = 13f
                setTextColor(0xFF6F675E.toInt())
                setPadding(dp(16), 0, dp(16), dp(10))
            })
            AttachmentActionLogic.fileMenuActions(meta.mimeType)
                .forEach { action -> addView(menuRow(meta, action)) }
            with(UiTheme) { allowShadowOverflow() }
        }
        dialog = AlertDialog.Builder(
            this, android.R.style.Theme_Material_Light_Dialog_Alert,
        )
            // 파일명이 아주 길어 다이얼로그가 화면보다 커져도
            // 메뉴 항목까지 스크롤해 닿을 수 있게 한다.
            .setView(ScrollView(this).apply { addView(column) })
            .setNegativeButton("취소") { _, _ -> finish() }
            .setOnCancelListener { finish() }
            .show()
    }

    /** 선 아이콘 + 이름 한 줄. 채운 아이콘은 쓰지 않는다. */
    private fun menuRow(
        meta: AttachmentMeta,
        action: AttachmentActionLogic.Action,
    ): LinearLayout {
        val icon = when (action) {
            AttachmentActionLogic.Action.OPEN -> LineIcon.EYE
            AttachmentActionLogic.Action.DOWNLOAD -> LineIcon.DOWNLOAD
            AttachmentActionLogic.Action.COPY -> LineIcon.COPY
            AttachmentActionLogic.Action.SHARE -> LineIcon.SHARE
        }
        return LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            isClickable = true
            isFocusable = true
            contentDescription =
                "${meta.fileName} ${AttachmentActionLogic.labelFor(action)}"
            setPadding(dp(16), dp(10), dp(16), dp(10))
            background = GradientDrawable().apply {
                cornerRadius = dp(12).toFloat()
                setColor(UiTheme.UNSELECTED)
                setStroke(dp(1), UiTheme.UNSELECTED_BORDER)
            }
            elevation = dp(1).toFloat()
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(dp(8), dp(4), dp(8), dp(4)) }
            addView(
                LineIconView(this@AttachmentMenuActivity, icon, 0xFF33302B.toInt()),
                LinearLayout.LayoutParams(dp(24), dp(24)),
            )
            addView(
                TextView(this@AttachmentMenuActivity).apply {
                    text = AttachmentActionLogic.labelFor(action)
                    textSize = 16f
                    setSingleLine(false)
                    ellipsize = null
                    breakStrategy = android.text.Layout.BREAK_STRATEGY_SIMPLE
                    setTextColor(0xFF33302B.toInt())
                    setPadding(dp(14), 0, 0, 0)
                },
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ),
            )
            setOnClickListener {
                dialog?.dismiss()
                runAction(meta, action)
            }
        }
    }

    /**
     * 고른 동작 실행. 원본을 인증 다운로드 캐시에서 확보한 뒤
     * 열기·공유는 바로 띄우고, 다운로드는 백그라운드에서 저장한다.
     * 실패하면 메뉴를 다시 보여 다른 동작을 고를 수 있게 한다.
     */
    private fun runAction(
        meta: AttachmentMeta,
        action: AttachmentActionLogic.Action,
        announce: Boolean = true,
    ) {
        if (busy) return
        busy = true
        if (announce) toast("파일을 받는 중…")
        Thread {
            try {
                val file = AttachmentCache.ensureDownloaded(this, meta)
                when (action) {
                    AttachmentActionLogic.Action.DOWNLOAD -> {
                        val result = AttachmentActions.saveToDevice(this, meta, file)
                        runOnUiThread { onSaveResult(meta, result) }
                    }
                    AttachmentActionLogic.Action.OPEN -> runOnUiThread {
                        busy = false
                        if (destroyed || isFinishing) return@runOnUiThread
                        if (AttachmentActions.openExternally(this, meta, file)) {
                            finish()
                        } else {
                            toast("이 파일을 여는 앱이 없어요")
                            showMenu(meta)
                        }
                    }
                    AttachmentActionLogic.Action.SHARE -> runOnUiThread {
                        busy = false
                        if (destroyed || isFinishing) return@runOnUiThread
                        if (AttachmentActions.share(this, meta, file)) {
                            finish()
                        } else {
                            toast("공유할 앱이 없어요")
                            showMenu(meta)
                        }
                    }
                    // 파일 메뉴에는 복사가 없다(fileMenuActions가 보장).
                    AttachmentActionLogic.Action.COPY -> runOnUiThread {
                        busy = false
                        showMenu(meta)
                    }
                }
            } catch (e: Auth.ApiException) {
                runOnUiThread {
                    busy = false
                    if (!destroyed) {
                        toast(Auth.errorMessage(e.code))
                        showMenu(meta)
                    }
                }
            } catch (e: Exception) {
                runOnUiThread {
                    busy = false
                    if (!destroyed) {
                        toast("파일을 받지 못했어요. 네트워크를 확인해 주세요")
                        showMenu(meta)
                    }
                }
            }
        }.start()
    }

    private fun onSaveResult(
        meta: AttachmentMeta,
        result: AttachmentActions.SaveResult,
    ) {
        busy = false
        if (destroyed || isFinishing) return
        when (result) {
            is AttachmentActions.SaveResult.Saved -> {
                toast(
                    if (result.alreadyExisted) {
                        "이미 ${AttachmentActionLogic.savedLocationLabel(meta.mimeType)}에 있어요"
                    } else {
                        "${AttachmentActionLogic.savedLocationLabel(meta.mimeType)}에 저장했어요"
                    },
                )
                finish()
            }
            AttachmentActions.SaveResult.NeedsPermission -> {
                // API 28 이하만 여기 온다. 권한을 받으면 저장을 이어간다.
                requestPermissions(
                    arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE),
                    REQUEST_STORAGE,
                )
            }
            AttachmentActions.SaveResult.Failed -> {
                toast("저장하지 못했어요. 다시 해주세요")
                showMenu(meta)
            }
        }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        val current = meta ?: return
        if (requestCode != REQUEST_STORAGE) return
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) {
            runAction(
                current, AttachmentActionLogic.Action.DOWNLOAD,
                announce = false,
            )
        } else {
            toast("저장 권한이 있어야 다운로드할 수 있어요")
            showMenu(current)
        }
    }

    override fun onDestroy() {
        destroyed = true
        dialog?.dismiss()
        dialog = null
        super.onDestroy()
    }

    private fun toast(message: String) =
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    companion object {
        private const val REQUEST_STORAGE = 4102

        /** 오버레이 서비스에서 띄울 인텐트. 파일 경로는 넘기지 않는다. */
        fun intentFor(ctx: Context, meta: AttachmentMeta): Intent =
            AttachmentIntentExtras.put(
                Intent(ctx, AttachmentMenuActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                meta,
            )

    }
}
