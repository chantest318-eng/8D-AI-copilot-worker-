import React from 'react';
import { buildStructuredReport } from './structuredReport.js';

function TableBlock({ block }) {
  return (
    <section className='report-block'>
      <div className='report-block-head'>
        <h4>{block.title}</h4>
      </div>
      <div className='report-table-shell'>
        <table className='report-table'>
          <thead>
            <tr>
              {(block.columns || []).map((col) => <th key={col}>{col}</th>)}
            </tr>
          </thead>
          <tbody>
            {(block.rows || []).map((row, index) => (
              <tr key={`${block.title}-${index}`}>
                {(block.columns || []).map((col) => <td key={col}>{row[col] ?? ''}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function TextBlock({ block }) {
  return (
    <section className='report-block'>
      <div className='report-block-head'>
        <h4>{block.title}</h4>
      </div>
      <p className='report-paragraph'>{block.content || ''}</p>
    </section>
  );
}

function ListBlock({ block }) {
  return (
    <section className='report-block'>
      <div className='report-block-head'>
        <h4>{block.title}</h4>
      </div>
      <ul className='report-list'>
        {(block.items || []).map((item) => <li key={item}>{item}</li>)}
      </ul>
    </section>
  );
}

function BlockRenderer({ block }) {
  if (block.type === 'table') return <TableBlock block={block} />;
  if (block.type === 'list') return <ListBlock block={block} />;
  return <TextBlock block={block} />;
}

export function ReportSummaryCard({ issue, locale = 'zh', keepTags = true }) {
  const report = buildStructuredReport(issue, locale, { keepTags });
  return (
    <section className='report-summary-card'>
      <div className='report-summary-grid'>
        {report.meta.map(([label, value]) => (
          <div className='report-summary-item' key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      {report.missingInformation.length ? (
        <div className='report-missing-panel'>
          <strong>{locale === 'en' ? 'Missing Information' : '缺失信息清单'}</strong>
          <div className='plain-list top-gap'>
            {report.missingInformation.map((item) => <div className='helper-inline' key={item}>{item}</div>)}
          </div>
        </div>
      ) : null}
    </section>
  );
}

export default function StructuredReportView({ issue, locale = 'zh', keepTags = true, sectionCode = null }) {
  const report = buildStructuredReport(issue, locale, { keepTags });
  const rows = sectionCode ? report.sections.filter((section) => section.code === sectionCode) : report.sections;

  return (
    <div className='structured-report-stack'>
      {rows.map((section) => (
        <article className='structured-section-card' key={section.code}>
          <div className='structured-section-head'>
            <div className='eyebrow'>{section.code}</div>
            <h3>{section.title}</h3>
          </div>
          <p className='structured-section-summary'>{section.summary}</p>
          <div className='structured-section-blocks'>
            {section.blocks.map((block) => <BlockRenderer block={block} key={`${section.code}-${block.title}`} />)}
          </div>
        </article>
      ))}
    </div>
  );
}
