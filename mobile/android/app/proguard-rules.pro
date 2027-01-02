# Règles R8 de l'APK de production (lues automatiquement par le plugin Flutter).

# Lecture du texte des pièces (google_mlkit_text_recognition) : seul l'alphabet latin est inclus.
# Le plugin cite aussi les lecteurs chinois, devanagari, japonais et coréen, que l'application
# n'embarque pas (ils alourdiraient l'APK) et n'appelle jamais.
-dontwarn com.google.mlkit.vision.text.chinese.**
-dontwarn com.google.mlkit.vision.text.devanagari.**
-dontwarn com.google.mlkit.vision.text.japanese.**
-dontwarn com.google.mlkit.vision.text.korean.**
