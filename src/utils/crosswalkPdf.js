import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { normalizeToArray } from "./collections";
import { MATCH_THRESHOLD, WEIGHT_LABELS, clampWeight, computeMatchScore } from "./matchScore";
import { splitOutcomeDisplayParts } from "./outcomeText";

// Builds the crosswalk PDF to look like the crosswalk page: the weighted match bar, a color legend, and outcomes drawn as
// rounded cards whose border color shows their importance.

const MARGIN = 36;
const FOOTER_SPACE = 40;

// Colors as RGB, matching the variables in src/index.css.
const COLORS = {
  indigo: [1, 29, 73],
  cunyBlue: [0, 51, 161],
  azure: [31, 92, 255],
  taxi: [255, 183, 27],
  muted: [91, 104, 128],
  text: [40, 48, 66],
  panel: [248, 251, 255],
  panelBorder: [208, 218, 238],
  track: [232, 238, 248],
  card: [255, 255, 255],
  dropArea: [178, 194, 222],
};

// Border color per importance level, as on the page: red, yellow, grey, blue, green.
const WEIGHT_COLORS = {
  [-2]: [193, 18, 31],
  [-1]: [255, 183, 27],
  0: [167, 168, 170],
  1: [31, 92, 255],
  2: [46, 133, 64],
};

const FONT_SIZE = 9;
const LINE_HEIGHT = FONT_SIZE * 1.3;
const CARD_PADDING = 6;
const CARD_GAP = 5;
const CARD_RADIUS = 4;
const BULLET_INDENT = 10;
const CELL_PADDING = 4;
const DROP_AREA_PADDING = 5;

// The built-in PDF fonts only cover Latin-1 plus a few typographic marks; anything else would print as garbage.
// Character codes keep this file plain ASCII.
const BULLET = String.fromCharCode(0x2022);
const EXTRA_SUPPORTED_CODES = new Set([0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2026, 0x20ac, 0x2122]);
const SYMBOL_REPLACEMENTS = new Map([
  [0x2192, "->"],
  [0x2265, ">="],
  [0x2264, "<="],
  [0x2260, "!="],
  [0x2011, "-"],
  [0x2212, "-"],
  [0x200b, ""],
  [0xa0, " "],
  [0x09, " "],
]);

const toPdfChar = (character) => {
  const code = character.codePointAt(0);
  const isSupported =
    code === 0x0a || (code >= 0x20 && code <= 0x7e) || (code >= 0xa1 && code <= 0xff) || EXTRA_SUPPORTED_CODES.has(code);

  return isSupported ? character : (SYMBOL_REPLACEMENTS.get(code) ?? "?");
};

const toPdfText = (value) =>
  Array.from(String(value ?? "").replace(/\r/g, "").replace(/^- /gm, `${BULLET} `), toPdfChar).join("");

const setFont = (doc, style = "normal", size = FONT_SIZE, color = COLORS.text) => {
  doc.setFont("helvetica", style);
  doc.setFontSize(size);
  doc.setTextColor(...color);
};

// ---------- Cards ----------

// Measures one outcome card (bold heading, statement, bullets) at a given width. Returns its height and a draw function.
const layoutCard = (doc, { text, category, weight, border, fill = COLORS.card, placeholder }) => {
  const { bullets, heading, statementBody } = splitOutcomeDisplayParts(text ?? "");
  const headingText = toPdfText(category || heading);
  const statement = toPdfText(statementBody);
  const bulletTexts = bullets.map(toPdfText);
  const borderColor = border ?? WEIGHT_COLORS[clampWeight(weight ?? 0)];

  return (width) => {
    const inner = width - CARD_PADDING * 2;
    const blocks = [];

    if (headingText) {
      setFont(doc, "bold");
      blocks.push({ lines: doc.splitTextToSize(headingText, inner), style: "bold", color: COLORS.indigo, indent: 0 });
    }
    setFont(doc, "normal");
    if (statement) {
      blocks.push({ lines: doc.splitTextToSize(statement, inner), style: "normal", color: COLORS.text, indent: 0 });
    }
    bulletTexts.forEach((bullet) => {
      blocks.push({ lines: doc.splitTextToSize(bullet, inner - BULLET_INDENT), style: "normal", color: COLORS.text, indent: BULLET_INDENT, bullet: true });
    });
    if (!blocks.length && placeholder) {
      blocks.push({ lines: [placeholder], style: "italic", color: COLORS.muted, indent: 0 });
    }

    const lineCount = blocks.reduce((sum, block) => sum + block.lines.length, 0);
    const height = CARD_PADDING * 2 + Math.max(1, lineCount) * LINE_HEIGHT;

    const draw = (x, y) => {
      doc.setLineWidth(1.2);
      doc.setDrawColor(...borderColor);
      doc.setFillColor(...fill);
      doc.roundedRect(x, y, width, height, CARD_RADIUS, CARD_RADIUS, "FD");

      let lineY = y + CARD_PADDING;
      blocks.forEach((block) => {
        setFont(doc, block.style, FONT_SIZE, block.color);
        block.lines.forEach((line, index) => {
          if (block.bullet && index === 0) {
            doc.text(BULLET, x + CARD_PADDING + 2, lineY, { baseline: "top" });
          }
          doc.text(line, x + CARD_PADDING + block.indent, lineY, { baseline: "top" });
          lineY += LINE_HEIGHT;
        });
      });
    };

    return { height, draw };
  };
};

// A column of cards inside a dashed "Matches" area, as on the page.
const layoutMatchesArea = (doc, cards) => (width) => {
  const inner = width - DROP_AREA_PADDING * 2;
  const laidOut = cards.map((card) => card(inner));
  const contentHeight = laidOut.length
    ? laidOut.reduce((sum, card) => sum + card.height, 0) + CARD_GAP * (laidOut.length - 1)
    : LINE_HEIGHT;
  const height = contentHeight + DROP_AREA_PADDING * 2;

  const draw = (x, y) => {
    doc.setLineWidth(1);
    doc.setDrawColor(...COLORS.dropArea);
    doc.setLineDashPattern([3, 2], 0);
    doc.roundedRect(x, y, width, height, CARD_RADIUS, CARD_RADIUS, "S");
    doc.setLineDashPattern([], 0);

    if (!laidOut.length) {
      setFont(doc, "italic", FONT_SIZE, COLORS.muted);
      doc.text("No matches", x + DROP_AREA_PADDING + 2, y + DROP_AREA_PADDING, { baseline: "top" });
      return;
    }

    let cardY = y + DROP_AREA_PADDING;
    laidOut.forEach((card) => {
      card.draw(x + DROP_AREA_PADDING, cardY);
      cardY += card.height + CARD_GAP;
    });
  };

  return { height, draw };
};

// Plain-text version of a cell, for a row too tall to fit on one page (the table then splits it across pages).
const plainOutcomeText = (text, category) => toPdfText([category, text].filter(Boolean).join("\n"));

// ---------- Match panel ----------

const drawMatchPanel = (doc, { y, width, score }) => {
  const height = 64;
  const percent = Math.round(score * 100);
  const thresholdPercent = Math.round(MATCH_THRESHOLD * 100);
  const reached = score >= MATCH_THRESHOLD;

  doc.setLineWidth(1);
  doc.setDrawColor(...COLORS.panelBorder);
  doc.setFillColor(...COLORS.panel);
  doc.roundedRect(MARGIN, y, width, height, 6, 6, "FD");

  const inner = width - 24;
  const x = MARGIN + 12;

  setFont(doc, "normal", 11, COLORS.indigo);
  doc.text("Weighted match: ", x, y + 10, { baseline: "top" });
  const labelWidth = doc.getTextWidth("Weighted match: ");
  setFont(doc, "bold", 11, COLORS.indigo);
  doc.text(`${percent}%`, x + labelWidth, y + 10, { baseline: "top" });

  const status = reached ? `Reached the ${thresholdPercent}% match threshold` : `${thresholdPercent}% needed for a match`;
  setFont(doc, reached ? "bold" : "normal", 9, reached ? COLORS.cunyBlue : COLORS.muted);
  doc.text(status, x + inner, y + 11, { baseline: "top", align: "right" });

  // Bar with the threshold marker
  const barY = y + 28;
  const barHeight = 9;
  doc.setDrawColor(...COLORS.panelBorder);
  doc.setFillColor(...COLORS.track);
  doc.roundedRect(x, barY, inner, barHeight, barHeight / 2, barHeight / 2, "FD");
  const fillWidth = Math.max(0, Math.min(1, score)) * inner;
  if (fillWidth > 0) {
    doc.setFillColor(...(reached ? COLORS.cunyBlue : COLORS.azure));
    doc.roundedRect(x, barY, Math.max(fillWidth, barHeight), barHeight, barHeight / 2, barHeight / 2, "F");
  }
  doc.setFillColor(...COLORS.taxi);
  doc.rect(x + MATCH_THRESHOLD * inner - 1, barY - 3, 2.5, barHeight + 6, "F");

  // Legend
  let legendX = x;
  const legendY = barY + barHeight + 9;
  [2, 1, 0, -1, -2].forEach((level) => {
    doc.setLineWidth(1.2);
    doc.setDrawColor(...WEIGHT_COLORS[level]);
    doc.setFillColor(...COLORS.card);
    doc.roundedRect(legendX, legendY, 14, 8, 2, 2, "FD");
    setFont(doc, "normal", 8, COLORS.muted);
    doc.text(WEIGHT_LABELS[level], legendX + 18, legendY + 0.5, { baseline: "top" });
    legendX += 18 + doc.getTextWidth(WEIGHT_LABELS[level]) + 14;
  });

  return y + height;
};

// ---------- Tables of cards ----------

// Draws a table whose cells are card layouts. columns: [{ header, width, halign }]; rows: arrays of layout functions
// (width => { height, draw }), or of plain strings for a fallback row.
const drawCardTable = (doc, { startY, columns, rows, plainRows }) => {
  const pageHeight = doc.internal.pageSize.getHeight();
  const maxRowHeight = pageHeight - MARGIN - FOOTER_SPACE - 40;

  // Lay out every card now, so each row's height is known before the table is drawn.
  const laidOutRows = rows.map((row, rowIndex) => {
    const cells = row.map((layout, columnIndex) => layout(columns[columnIndex].width - CELL_PADDING * 2));
    const tallest = Math.max(...cells.map((cell) => cell.height));
    return tallest + CELL_PADDING * 2 > maxRowHeight ? { fallback: plainRows[rowIndex] } : { cells, height: tallest };
  });

  autoTable(doc, {
    startY,
    head: [columns.map((column) => column.header)],
    body: laidOutRows.map((row) => (row.fallback ? row.fallback : columns.map(() => ""))),
    theme: "plain",
    margin: { left: MARGIN, right: MARGIN, bottom: FOOTER_SPACE },
    showHead: "everyPage",
    rowPageBreak: "avoid",
    styles: { font: "helvetica", fontSize: FONT_SIZE, cellPadding: CELL_PADDING, overflow: "linebreak", valign: "top", textColor: COLORS.text },
    headStyles: { textColor: COLORS.cunyBlue, fontStyle: "bold", fontSize: 11 },
    columnStyles: Object.fromEntries(columns.map((column, index) => [index, { cellWidth: column.width }])),
    // Card rows are drawn here; plain-text fallback rows (and the continuation pieces the table creates when it splits
    // such a row across pages) are left to the table.
    didParseCell: (data) => {
      if (data.section === "head") {
        data.cell.styles.halign = columns[data.column.index].halign ?? "left";
        return;
      }
      const row = data.section === "body" ? laidOutRows[data.row.index] : null;
      if (row?.cells) {
        data.cell.styles.minCellHeight = row.height + CELL_PADDING * 2;
      }
    },
    didDrawCell: (data) => {
      const row = data.section === "body" ? laidOutRows[data.row.index] : null;
      if (row?.cells) {
        row.cells[data.column.index].draw(data.cell.x + CELL_PADDING, data.cell.y + CELL_PADDING);
      }
    },
  });

  return doc.lastAutoTable.finalY;
};

const addHeading = (doc, text, y) => {
  const pageHeight = doc.internal.pageSize.getHeight();
  let headingY = y;

  if (headingY > pageHeight - 120) {
    doc.addPage();
    headingY = MARGIN + 12;
  }

  setFont(doc, "bold", 13, COLORS.cunyBlue);
  doc.text(text, MARGIN, headingY);

  return headingY + 8;
};

export const buildCrosswalkPdf = ({
  leTitle,
  ccTitle,
  certLines,
  certOutcomeRows = [],
  syllLines,
  syllOutcomeRows = [],
  matchesByRow = {},
  notesByRow = {},
}) => {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "letter" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const textWidth = pageWidth - MARGIN * 2;

  setFont(doc, "bold", 18, COLORS.indigo);
  doc.text("Crosswalk", MARGIN, MARGIN + 10);

  setFont(doc, "normal", 10, COLORS.muted);
  const summary = doc.splitTextToSize(
    toPdfText(
      `Learning experience: ${leTitle || "Not specified"}\nCUNY course: ${ccTitle || "Not specified"}\nCreated: ${new Date().toLocaleDateString()}`,
    ),
    textWidth,
  );
  doc.text(summary, MARGIN, MARGIN + 28);

  const { score } = computeMatchScore({ courseRows: syllOutcomeRows, certRows: certOutcomeRows, matchesByRow });
  let y = drawMatchPanel(doc, { y: MARGIN + 28 + summary.length * 12 + 4, width: textWidth, score });

  // Learning experience outcomes, numbered, as cards
  const certCard = (index) =>
    layoutCard(doc, { text: certLines[index], category: certOutcomeRows[index]?.category, weight: certOutcomeRows[index]?.weight });
  const numberCell = (number) => (width) => ({
    height: LINE_HEIGHT,
    draw: (x, cellY) => {
      setFont(doc, "bold", FONT_SIZE, COLORS.muted);
      doc.text(String(number), x + width, cellY + CARD_PADDING, { baseline: "top", align: "right" });
    },
  });

  y = addHeading(doc, `${toPdfText(leTitle) || "Learning Experience"} Outcomes`, y + 26);
  y = drawCardTable(doc, {
    startY: y,
    columns: [
      { header: "#", width: 30, halign: "right" },
      { header: "Outcome", width: textWidth - 30 },
    ],
    rows: certLines.map((_, index) => [numberCell(index + 1), certCard(index)]),
    plainRows: certLines.map((line, index) => [String(index + 1), plainOutcomeText(line, certOutcomeRows[index]?.category)]),
  });

  // The crosswalk: course outcome | matches | notes, as on the page
  const matchedIndexes = (rowId) =>
    normalizeToArray(matchesByRow[rowId])
      .map((matchedId) => Number(String(matchedId).replace("cert-", "")))
      .filter((index) => certLines[index] !== undefined);

  y = addHeading(doc, "Crosswalk", y + 26);
  const courseWidth = Math.round(textWidth * 0.34);
  const matchesWidth = Math.round(textWidth * 0.38);
  drawCardTable(doc, {
    startY: y,
    columns: [
      { header: `${toPdfText(ccTitle) || "Course"} Learning Objectives`, width: courseWidth },
      { header: "Matches", width: matchesWidth, halign: "center" },
      { header: "Notes", width: textWidth - courseWidth - matchesWidth, halign: "center" },
    ],
    rows: syllLines.map((line, index) => {
      const rowId = `drop-${index}`;
      return [
        layoutCard(doc, { text: line, category: syllOutcomeRows[index]?.category, weight: syllOutcomeRows[index]?.weight }),
        layoutMatchesArea(doc, matchedIndexes(rowId).map(certCard)),
        layoutCard(doc, { text: notesByRow[rowId] ?? "", border: COLORS.panelBorder, placeholder: "No notes" }),
      ];
    }),
    plainRows: syllLines.map((line, index) => {
      const rowId = `drop-${index}`;
      const matches = matchedIndexes(rowId)
        .map((certIndex) => `${certIndex + 1}. ${plainOutcomeText(certLines[certIndex], certOutcomeRows[certIndex]?.category)}`)
        .join("\n\n");
      return [plainOutcomeText(line, syllOutcomeRows[index]?.category), matches || "-", toPdfText(notesByRow[rowId])];
    }),
  });

  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    setFont(doc, "normal", 8, COLORS.muted);
    doc.text(`Page ${page} of ${pageCount}`, pageWidth - MARGIN, pageHeight - 18, { align: "right" });
  }

  return doc;
};

export const downloadCrosswalkPdf = (data) => {
  const safeTitle =
    (data.ccTitle || data.leTitle || "crosswalk")
      .trim()
      .replace(/[<>:"/\\|?*]/g, "-")
      .replace(/\s+/g, "-")
      .slice(0, 100) || "crosswalk";

  buildCrosswalkPdf(data).save(`${safeTitle}.pdf`);
};
