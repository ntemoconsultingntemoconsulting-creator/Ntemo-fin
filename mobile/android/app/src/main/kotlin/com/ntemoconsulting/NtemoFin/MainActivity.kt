package com.ntemoconsulting.NtemoFin

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

// FlutterFragmentActivity : exigée par local_auth pour la fenêtre d'empreinte.
class MainActivity : FlutterFragmentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Canal des notifications envoyées par le serveur (android.notification.channelId = "ntemo").
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val canal = NotificationChannel("ntemo", "Tontines et rappels", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Invitations, demandes, démarrage des tontines et rappels de cotisation."
            }
            getSystemService(NotificationManager::class.java).createNotificationChannel(canal)
        }
    }

    // Partage d'une invitation sur WhatsApp, ouvert PAR-DESSUS l'application : la fenêtre de partage
    // de WhatsApp rejoint la pile de NTÊMO, et l'envoi (ou le retour) ramène sur le même écran.
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "ntemo/whatsapp").setMethodCallHandler { appel, resultat ->
            when (appel.method) {
                "disponible" -> resultat.success(whatsapp() != null)
                "partager" -> {
                    val texte = appel.argument<String>("texte") ?: ""
                    val telephone = appel.argument<String>("telephone")
                    resultat.success(partager(texte, telephone))
                }
                else -> resultat.notImplemented()
            }
        }
    }

    /** WhatsApp installé (ou WhatsApp Business), sinon null. */
    private fun whatsapp(): String? = listOf("com.whatsapp", "com.whatsapp.w4b").firstOrNull { paquet ->
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.getPackageInfo(paquet, PackageManager.PackageInfoFlags.of(0))
            } else {
                @Suppress("DEPRECATION") packageManager.getPackageInfo(paquet, 0)
            }
            true
        } catch (e: PackageManager.NameNotFoundException) {
            false
        }
    }

    /**
     * Ouvre le partage de WhatsApp avec le message déjà écrit. Avec un numéro (chiffres, indicatif
     * compris), la discussion avec ce numéro s'ouvre directement. Sans WhatsApp : menu de partage
     * du téléphone. Renvoie "WHATSAPP", "AUTRE" ou "ECHEC".
     */
    private fun partager(texte: String, telephone: String?): String {
        val paquet = whatsapp()
        if (paquet != null) {
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, texte)
                setPackage(paquet)
                if (!telephone.isNullOrBlank()) putExtra("jid", telephone.filter { it.isDigit() } + "@s.whatsapp.net")
            }
            try {
                startActivity(intent)
                return "WHATSAPP"
            } catch (e: ActivityNotFoundException) {
                // Version de WhatsApp sans partage de texte : menu du téléphone ci-dessous.
            }
        }
        return try {
            val envoi = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, texte)
            }
            startActivity(Intent.createChooser(envoi, "Inviter avec…"))
            "AUTRE"
        } catch (e: ActivityNotFoundException) {
            "ECHEC"
        }
    }
}
