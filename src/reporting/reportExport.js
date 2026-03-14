import { buildExportText, buildReportHtml, buildStructuredReport } from './structuredReport.js';

function sanitizeFilename(value) {
  return String(value || '8d-report').replace(/[\\/:*?"<>|]/g, '_');
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function flattenTableRows(block) {
  const columns = block.columns || [];
  return [columns, ...(block.rows || []).map((row) => columns.map((col) => String(row[col] ?? '')))];
}

function chunk(items, size) {
  const result = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

async function exportPdf(issue, locale, keepTags) {
  const { default: html2pdf } = await import('html2pdf.js');
  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '0';
  container.style.top = '0';
  container.style.width = '1120px';
  container.style.maxHeight = '100vh';
  container.style.overflow = 'auto';
  container.style.background = '#ffffff';
  container.style.opacity = '0.01';
  container.style.pointerEvents = 'none';
  container.style.zIndex = '-1';
  container.style.visibility = 'visible';
  container.innerHTML = `<div class="pdf-render-root">${buildReportHtml(issue, locale, { keepTags, documentMode: false })}</div>`;
  document.body.appendChild(container);
  try {
    const target = container.querySelector('.pdf-render-root') || container;
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
    await html2pdf().set({
      margin: [10, 8, 10, 8],
      filename: `${sanitizeFilename(issue?.title)}.pdf`,
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        windowWidth: target.scrollWidth || 1120,
        windowHeight: target.scrollHeight || 1600,
      },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
      pagebreak: { mode: ['css', 'legacy'] },
    }).from(target).save();
  } finally {
    document.body.removeChild(container);
  }
}

async function exportWord(issue, locale, keepTags) {
  const { Document, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType, HeadingLevel } = await import('docx');
  const report = buildStructuredReport(issue, locale, { keepTags });
  const font = 'Microsoft YaHei';
  const children = [
    new Paragraph({ children: [new TextRun({ text: report.title, bold: true, font, size: 34 })], heading: HeadingLevel.TITLE }),
    ...report.meta.map(([label, value]) => new Paragraph({
      children: [
        new TextRun({ text: `${label}: `, bold: true, font }),
        new TextRun({ text: String(value), font }),
      ],
    })),
  ];

  report.sections.forEach((section) => {
    children.push(new Paragraph({ children: [new TextRun({ text: `${section.code} ${section.title}`, bold: true, font, size: 28 })], heading: HeadingLevel.HEADING_1 }));
    children.push(new Paragraph({ children: [new TextRun({ text: section.summary || '', font })] }));
    section.blocks.forEach((block) => {
      children.push(new Paragraph({ children: [new TextRun({ text: block.title, bold: true, font, size: 24 })], heading: HeadingLevel.HEADING_2 }));
      if (block.type === 'table') {
        const columns = block.columns || [];
        const rows = [
          new TableRow({
            children: columns.map((col) => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: col, bold: true, font })] })] })),
          }),
          ...(block.rows || []).map((row) => new TableRow({
            children: columns.map((col) => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: String(row[col] ?? ''), font })] })] })),
          })),
        ];
        children.push(new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }));
      } else if (block.type === 'list') {
        (block.items || []).forEach((item) => children.push(new Paragraph({
          children: [new TextRun({ text: item, font })],
          bullet: { level: 0 },
        })));
      } else {
        children.push(new Paragraph({ children: [new TextRun({ text: block.content || '', font })] }));
      }
    });
  });

  if (report.missingInformation.length) {
    children.push(new Paragraph({ children: [new TextRun({ text: locale === 'en' ? 'Missing Information' : '缺失信息清单', bold: true, font, size: 28 })], heading: HeadingLevel.HEADING_1 }));
    report.missingInformation.forEach((item) => children.push(new Paragraph({
      children: [new TextRun({ text: item, font })],
      bullet: { level: 0 },
    })));
  }

  const doc = new Document({
    styles: { default: { document: { run: { font } } } },
    sections: [{ children }],
  });
  triggerBlobDownload(await Packer.toBlob(doc), `${sanitizeFilename(report.title)}.docx`);
}

async function exportPpt(issue, locale, keepTags) {
  const { default: PptxGenJS } = await import('pptxgenjs');
  const report = buildStructuredReport(issue, locale, { keepTags });
  const font = 'Microsoft YaHei';
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = '8D AI Copilot';
  pptx.subject = report.title;
  pptx.title = report.title;
  pptx.company = '8D AI Copilot';
  pptx.lang = locale === 'en' ? 'en-US' : 'zh-CN';
  pptx.theme = { headFontFace: font, bodyFontFace: font, lang: pptx.lang };

  const cover = pptx.addSlide();
  cover.background = { color: 'FFFDF9' };
  cover.addText(report.title, { x: 0.45, y: 0.35, w: 12.2, h: 0.5, fontFace: font, fontSize: 22, bold: true, color: '1D1A17' });
  cover.addText(report.meta.map(([label, value]) => `${label}: ${value}`).join('\n'), {
    x: 0.5, y: 1.02, w: 12, h: 2.8, fontFace: font, fontSize: 10.5, color: '403A34', margin: 0.04, valign: 'top',
  });

  report.sections.forEach((section) => {
    const blockChunks = chunk(section.blocks, 2);
    blockChunks.forEach((group, groupIndex) => {
      const slide = pptx.addSlide();
      slide.background = { color: 'FFFDF9' };
      slide.addText(`${section.code} ${section.title}${groupIndex ? ` (${groupIndex + 1})` : ''}`, {
        x: 0.4, y: 0.28, w: 12.4, h: 0.42, fontFace: font, fontSize: 18.5, bold: true, color: '1D1A17',
      });
      slide.addText(section.summary || '', {
        x: 0.45, y: 0.76, w: 12.1, h: 0.52, fontFace: font, fontSize: 9.8, color: '5A5149', margin: 0.03,
      });

      let cursorY = 1.42;
      group.forEach((block) => {
        slide.addText(block.title, {
          x: 0.48, y: cursorY, w: 12, h: 0.22, fontFace: font, fontSize: 11.6, bold: true, color: 'A0521B',
        });
        cursorY += 0.28;
        if (block.type === 'table') {
          const tableRows = flattenTableRows(block);
          const tableHeight = Math.min(Math.max(tableRows.length * 0.28, 0.8), 2.3);
          slide.addTable(tableRows.slice(0, 7), {
            x: 0.5, y: cursorY, w: 12, fontFace: font, fontSize: 8.2, color: '1D1A17',
            fill: 'FFFDF9', border: { type: 'solid', color: 'D6CDC0', pt: 1 }, margin: 0.03, rowH: 0.28,
          });
          cursorY += tableHeight + 0.18;
        } else if (block.type === 'list') {
          slide.addText((block.items || []).slice(0, 6).map((item) => ({ text: item, options: { bullet: { indent: 16 } } })), {
            x: 0.7, y: cursorY, w: 11.5, h: 1.35, fontFace: font, fontSize: 9.3, color: '2C2722', margin: 0.03,
          });
          cursorY += 1.24;
        } else {
          slide.addText(String(block.content || '').slice(0, 320), {
            x: 0.58, y: cursorY, w: 11.85, h: 0.95, fontFace: font, fontSize: 9.3, color: '2C2722', margin: 0.03, valign: 'top',
          });
          cursorY += 0.98;
        }
      });
    });
  });

  if (report.missingInformation.length) {
    const slide = pptx.addSlide();
    slide.background = { color: 'FFFDF9' };
    slide.addText(locale === 'en' ? 'Missing Information' : '缺失信息清单', {
      x: 0.45, y: 0.35, w: 12.2, h: 0.42, fontFace: font, fontSize: 19, bold: true, color: '1D1A17',
    });
    slide.addText(report.missingInformation.slice(0, 10).map((item) => ({ text: item, options: { bullet: { indent: 16 } } })), {
      x: 0.7, y: 1.0, w: 11.6, h: 4.4, fontFace: font, fontSize: 10, color: '2C2722', margin: 0.04,
    });
  }

  await pptx.writeFile({ fileName: `${sanitizeFilename(report.title)}.pptx` });
}

async function exportHtmlDoc(issue, locale, keepTags, extension) {
  const html = buildReportHtml(issue, locale, { keepTags, documentMode: true });
  const mime = extension === 'doc' ? 'application/msword;charset=utf-8' : 'text/html;charset=utf-8';
  triggerBlobDownload(new Blob([html], { type: mime }), `${sanitizeFilename(issue?.title)}.${extension}`);
}

export async function exportReportFile({ issue, format, locale = 'zh', keepTags = true }) {
  if (!issue) return;
  if (format === 'pdf') return exportPdf(issue, locale, keepTags);
  if (format === 'docx') return exportWord(issue, locale, keepTags);
  if (format === 'ppt') return exportPpt(issue, locale, keepTags);
  if (format === 'md') return triggerBlobDownload(new Blob([buildExportText(issue, locale, { keepTags })], { type: 'text/markdown;charset=utf-8' }), `${sanitizeFilename(issue.title)}.md`);
  if (format === 'doc') return exportHtmlDoc(issue, locale, keepTags, 'doc');
  if (format === 'html') return exportHtmlDoc(issue, locale, keepTags, 'html');
  return triggerBlobDownload(new Blob([buildExportText(issue, locale, { keepTags })], { type: 'text/plain;charset=utf-8' }), `${sanitizeFilename(issue.title)}.txt`);
}
