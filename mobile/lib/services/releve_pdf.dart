import 'package:flutter/services.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

import '../models/releve.dart';
import 'regles.dart';

/// Met en page un relevé de compte [CPT-08] en PDF (A4), à partir des données du serveur.
/// Le contenu vient tel quel du registre : la mise en page n'ajoute ni ne recalcule aucun montant.
Future<Uint8List> releveEnPdf(ReleveCompte r) async {
  Future<pw.Font> police(String graisse) async => pw.Font.ttf(await rootBundle.load('assets/polices/Inter-$graisse.ttf'));
  final normal = await police('Regular');
  final moyen = await police('Medium');
  final gras = await police('Bold');
  final logo = pw.MemoryImage((await rootBundle.load('assets/marque/logo.png')).buffer.asUint8List());

  const bleu = PdfColor.fromInt(0xFF1A4FBF);
  const encre = PdfColor.fromInt(0xFF101828);
  const gris = PdfColor.fromInt(0xFF667085);
  const trait = PdfColor.fromInt(0xFFE4E7EC);
  const fond = PdfColor.fromInt(0xFFF2F5FB);
  const vert = PdfColor.fromInt(0xFF117A45);
  const rouge = PdfColor.fromInt(0xFFB42318);

  pw.TextStyle style(double taille, {pw.Font? f, PdfColor couleur = encre}) => pw.TextStyle(font: f ?? normal, fontSize: taille, color: couleur);
  final date = jourLisible;
  String quand(DateTime d) => '${date(d)} à ${heureCourte(d)}';
  final periode = libellePeriode(r.periode);

  pw.Widget cadre(String titre, List<String?> lignes) => pw.Expanded(
        child: pw.Container(
          padding: const pw.EdgeInsets.all(10),
          decoration: pw.BoxDecoration(border: pw.Border.all(color: trait), borderRadius: pw.BorderRadius.circular(6)),
          child: pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.start, children: [
            pw.Text(titre.toUpperCase(), style: style(7.5, f: gras, couleur: gris)),
            pw.SizedBox(height: 4),
            for (final (i, l) in lignes.whereType<String>().indexed)
              pw.Padding(
                padding: const pw.EdgeInsets.only(top: 1.5),
                child: pw.Text(l, style: i == 0 ? style(10, f: gras) : style(8.5, couleur: encre)),
              ),
          ]),
        ),
      );

  pw.Widget chiffre(String libelle, int montant, {PdfColor couleur = encre, bool fort = false}) => pw.Expanded(
        child: pw.Container(
          padding: const pw.EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          color: fort ? bleu : fond,
          child: pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.start, children: [
            pw.Text(libelle, style: style(7.5, f: moyen, couleur: fort ? PdfColors.white : gris)),
            pw.SizedBox(height: 3),
            pw.Text(fcfa(montant), style: style(11, f: gras, couleur: fort ? PdfColors.white : couleur)),
          ]),
        ),
      );

  final doc = pw.Document(
    title: 'Relevé de compte $periode',
    author: r.etablissementSigle,
    creator: 'NTÊMO Fin',
    subject: r.numero,
  );
  doc.addPage(
    pw.MultiPage(
      pageFormat: PdfPageFormat.a4,
      margin: const pw.EdgeInsets.fromLTRB(36, 36, 36, 40),
      theme: pw.ThemeData.withFont(base: normal, bold: gras),
      header: (c) => c.pageNumber == 1
          ? pw.SizedBox()
          : pw.Padding(
              padding: const pw.EdgeInsets.only(bottom: 10),
              child: pw.Text('Relevé ${r.numero} · $periode', style: style(8, couleur: gris)),
            ),
      footer: (c) => pw.Container(
        padding: const pw.EdgeInsets.only(top: 8),
        decoration: const pw.BoxDecoration(border: pw.Border(top: pw.BorderSide(color: trait))),
        child: pw.Row(crossAxisAlignment: pw.CrossAxisAlignment.start, children: [
          pw.Expanded(
            child: pw.Text(
              'Relevé établi le ${quand(r.editeLe)} à partir du registre de ${r.etablissementSigle}, qui tient votre compte. '
              'Une opération vous semble inexacte ? Signalez-la dans l’application (Aide et support).',
              style: style(7, couleur: gris),
            ),
          ),
          pw.SizedBox(width: 12),
          pw.Text('Page ${c.pageNumber} sur ${c.pagesCount}', style: style(7, couleur: gris)),
        ]),
      ),
      build: (c) => [
        // En-tête : la marque à gauche, le document à droite.
        pw.Row(crossAxisAlignment: pw.CrossAxisAlignment.start, children: [
          pw.Image(logo, width: 38, height: 34),
          pw.SizedBox(width: 8),
          pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.start, children: [
            pw.Text('NTÊMO Fin', style: style(15, f: gras, couleur: bleu)),
            pw.Text('Épargne, tontines et collectes', style: style(8, couleur: gris)),
          ]),
          pw.Spacer(),
          pw.Column(crossAxisAlignment: pw.CrossAxisAlignment.end, children: [
            pw.Text('RELEVÉ DE COMPTE', style: style(14, f: gras)),
            pw.SizedBox(height: 2),
            pw.Text(periode, style: style(11, f: moyen, couleur: bleu)),
            pw.SizedBox(height: 2),
            pw.Text('N° ${r.numero}', style: style(8, couleur: gris)),
          ]),
        ]),
        pw.SizedBox(height: 6),
        pw.Text(
          r.moisEnCours
              ? 'Du ${date(r.du)} au ${quand(r.au)} (mois en cours : relevé provisoire)'
              : 'Du ${date(r.du)} au ${date(r.au.subtract(const Duration(seconds: 1)))}',
          style: style(8.5, couleur: gris),
        ),
        pw.SizedBox(height: 14),
        pw.Row(crossAxisAlignment: pw.CrossAxisAlignment.start, children: [
          cadre('Établissement', [
            r.etablissementSigle,
            r.etablissementRaisonSociale,
            if (r.agrement != null) 'Agrément COBAC n° ${r.agrement}',
            r.etablissementAdresse,
            r.etablissementVille,
          ]),
          pw.SizedBox(width: 10),
          cadre('Titulaire', [
            r.titulaire,
            r.telephone,
            [r.quartier, r.ville].whereType<String>().join(', ').isEmpty ? null : [r.quartier, r.ville].whereType<String>().join(', '),
            'Compte d’épargne n° ${r.numeroCompte}',
          ]),
        ]),
        pw.SizedBox(height: 12),
        pw.ClipRRect(
          horizontalRadius: 6,
          verticalRadius: 6,
          child: pw.Row(children: [
            chiffre('Solde au ${date(r.du)}', r.soldeOuverture),
            pw.SizedBox(width: 2),
            chiffre('Total des crédits', r.totalCredits, couleur: vert),
            pw.SizedBox(width: 2),
            chiffre('Total des débits', r.totalDebits, couleur: rouge),
            pw.SizedBox(width: 2),
            chiffre(r.moisEnCours ? 'Solde au ${date(r.au)}' : 'Solde de fin de mois', r.soldeCloture, fort: true),
          ]),
        ),
        pw.SizedBox(height: 16),
        pw.Text('Opérations (${r.lignes.length})', style: style(10, f: gras)),
        pw.SizedBox(height: 6),
        if (r.lignes.isEmpty)
          pw.Container(
            padding: const pw.EdgeInsets.all(14),
            color: fond,
            child: pw.Text('Aucun mouvement sur votre compte d’épargne pendant cette période.', style: style(9, couleur: gris)),
          )
        else
          pw.TableHelper.fromTextArray(
            headers: ['Date', 'Libellé', 'Référence', 'Débit', 'Crédit', 'Solde'],
            data: [
              for (final l in r.lignes)
                [
                  '${date(l.date)}\n${heureCourte(l.date)}',
                  l.libelle,
                  l.reference.length > 8 ? l.reference.substring(0, 8).toUpperCase() : l.reference.toUpperCase(),
                  l.debit > 0 ? fcfa(l.debit) : '',
                  l.credit > 0 ? fcfa(l.credit) : '',
                  fcfa(l.solde),
                ],
            ],
            border: null,
            headerStyle: style(7.5, f: gras, couleur: gris),
            headerDecoration: const pw.BoxDecoration(color: fond),
            cellStyle: style(8),
            cellPadding: const pw.EdgeInsets.symmetric(horizontal: 5, vertical: 5),
            rowDecoration: const pw.BoxDecoration(border: pw.Border(bottom: pw.BorderSide(color: trait, width: .5))),
            columnWidths: const {
              0: pw.FixedColumnWidth(62),
              1: pw.FlexColumnWidth(3),
              2: pw.FixedColumnWidth(52),
              3: pw.FixedColumnWidth(66),
              4: pw.FixedColumnWidth(66),
              5: pw.FixedColumnWidth(72),
            },
            cellAlignments: const {
              0: pw.Alignment.topLeft,
              1: pw.Alignment.topLeft,
              2: pw.Alignment.topLeft,
              3: pw.Alignment.topRight,
              4: pw.Alignment.topRight,
              5: pw.Alignment.topRight,
            },
            headerAlignments: const {3: pw.Alignment.centerRight, 4: pw.Alignment.centerRight, 5: pw.Alignment.centerRight},
          ),
        if (r.coffres.isNotEmpty) ...[
          pw.SizedBox(height: 16),
          pw.Text('Mes coffres', style: style(10, f: gras)),
          pw.SizedBox(height: 6),
          pw.TableHelper.fromTextArray(
            headers: ['Coffre', 'Début du mois', 'Versements', 'Intérêts', 'Retraits', 'Fin du mois'],
            data: [
              for (final k in r.coffres)
                [
                  k.cloture ? '${k.nom} (clôturé)' : k.nom,
                  fcfa(k.soldeOuverture),
                  k.versements > 0 ? fcfa(k.versements) : '',
                  k.interets > 0 ? fcfa(k.interets) : '',
                  k.retraits > 0 ? fcfa(k.retraits) : '',
                  fcfa(k.soldeCloture),
                ],
            ],
            border: null,
            headerStyle: style(7.5, f: gras, couleur: gris),
            headerDecoration: const pw.BoxDecoration(color: fond),
            cellStyle: style(8),
            cellPadding: const pw.EdgeInsets.symmetric(horizontal: 5, vertical: 5),
            rowDecoration: const pw.BoxDecoration(border: pw.Border(bottom: pw.BorderSide(color: trait, width: .5))),
            columnWidths: const {
              0: pw.FlexColumnWidth(3),
              1: pw.FixedColumnWidth(70),
              2: pw.FixedColumnWidth(66),
              3: pw.FixedColumnWidth(58),
              4: pw.FixedColumnWidth(62),
              5: pw.FixedColumnWidth(70),
            },
            cellAlignments: const {
              0: pw.Alignment.topLeft,
              1: pw.Alignment.topRight,
              2: pw.Alignment.topRight,
              3: pw.Alignment.topRight,
              4: pw.Alignment.topRight,
              5: pw.Alignment.topRight,
            },
            headerAlignments: const {
              1: pw.Alignment.centerRight,
              2: pw.Alignment.centerRight,
              3: pw.Alignment.centerRight,
              4: pw.Alignment.centerRight,
              5: pw.Alignment.centerRight,
            },
          ),
          if (r.interetsCoffres > 0) ...[
            pw.SizedBox(height: 4),
            pw.Text('Intérêts versés par ${r.etablissementSigle} ce mois-ci : ${fcfa(r.interetsCoffres)}.', style: style(8, f: moyen, couleur: vert)),
          ],
        ],
        pw.SizedBox(height: 10),
        pw.Text(
          r.coffres.isEmpty
              ? 'Seul le compte d’épargne figure dans le tableau des opérations. L’argent placé dans vos coffres y apparaît quand '
                  'il y entre ou en sort (« Vers le coffre… », « Retrait du coffre… »).'
              : 'Le tableau des opérations est celui du compte d’épargne. Les versements d’un coffre comprennent ceux venus de '
                  'votre épargne et, pour un coffre partagé, ceux de ses participants.',
          style: style(7.5, couleur: gris),
        ),
      ],
    ),
  );
  return doc.save();
}
