import React, { useEffect, useState } from 'react';
import { buildStructuredReport } from './structuredReport.js';

function isSameCell(left, right) {
  if (!left || !right) return false;
  return ['sectionCode', 'blockIndex', 'rowIndex', 'colKey', 'itemIndex', 'field'].every((key) => left[key] === right[key]);
}

function cloneSection(section) {
  return {
    ...section,
    blocks: (section.blocks || []).map((block) => ({
      ...block,
      columns: Array.isArray(block.columns) ? [...block.columns] : block.columns,
      rows: Array.isArray(block.rows) ? block.rows.map((row) => ({ ...row })) : block.rows,
      items: Array.isArray(block.items) ? [...block.items] : block.items,
    })),
  };
}

function applyCellEdit(section, cell, value) {
  const nextSection = cloneSection(section);
  if (cell.field === 'summary') {
    nextSection.summary = value;
    return nextSection;
  }
  const targetBlock = nextSection.blocks?.[cell.blockIndex];
  if (!targetBlock) return nextSection;
  if (cell.field === 'content') {
    targetBlock.content = value;
    return nextSection;
  }
  if (cell.field === 'item') {
    targetBlock.items = [...(targetBlock.items || [])];
    targetBlock.items[cell.itemIndex] = value;
    return nextSection;
  }
  if (cell.field === 'cell') {
    targetBlock.rows = (targetBlock.rows || []).map((row, rowIndex) => rowIndex === cell.rowIndex ? { ...row, [cell.colKey]: value } : { ...row });
    return nextSection;
  }
  return nextSection;
}

function InlineEditor({ value, onChange, onBlur, compact = false }) {
  return (
    <textarea
      className={`report-inline-editor ${compact ? 'compact' : ''}`.trim()}
      autoFocus
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
      onClick={(event) => event.stopPropagation()}
    />
  );
}

function TableBlock({ section, block, blockIndex, editable, editingCell, editingValue, onStartEdit, onChangeEdit, onCommitEdit }) {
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
            {(block.rows || []).map((row, rowIndex) => (
              <tr key={`${block.title}-${rowIndex}`}>
                {(block.columns || []).map((colKey) => {
                  const cell = { sectionCode: section.code, blockIndex, rowIndex, colKey, field: 'cell' };
                  const active = isSameCell(editingCell, cell);
                  return (
                    <td
                      key={colKey}
                      className={editable ? 'report-cell-editable' : ''}
                      onClick={() => editable && onStartEdit(cell, row[colKey] ?? '')}
                    >
                      {active ? (
                        <InlineEditor compact value={editingValue} onChange={onChangeEdit} onBlur={() => onCommitEdit(section)} />
                      ) : row[colKey] ?? ''}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function TextBlock({ section, block, blockIndex, editable, editingCell, editingValue, onStartEdit, onChangeEdit, onCommitEdit }) {
  const cell = { sectionCode: section.code, blockIndex, field: 'content' };
  const active = isSameCell(editingCell, cell);
  return (
    <section className='report-block'>
      <div className='report-block-head'>
        <h4>{block.title}</h4>
      </div>
      {active ? (
        <InlineEditor value={editingValue} onChange={onChangeEdit} onBlur={() => onCommitEdit(section)} />
      ) : (
        <p className={`report-paragraph ${editable ? 'report-cell-editable' : ''}`.trim()} onClick={() => editable && onStartEdit(cell, block.content || '')}>
          {block.content || ''}
        </p>
      )}
    </section>
  );
}

function ListBlock({ section, block, blockIndex, editable, editingCell, editingValue, onStartEdit, onChangeEdit, onCommitEdit }) {
  return (
    <section className='report-block'>
      <div className='report-block-head'>
        <h4>{block.title}</h4>
      </div>
      <ul className='report-list'>
        {(block.items || []).map((item, itemIndex) => {
          const cell = { sectionCode: section.code, blockIndex, itemIndex, field: 'item' };
          const active = isSameCell(editingCell, cell);
          return (
            <li key={`${block.title}-${itemIndex}`} className={editable ? 'report-cell-editable' : ''} onClick={() => editable && onStartEdit(cell, item || '')}>
              {active ? (
                <InlineEditor compact value={editingValue} onChange={onChangeEdit} onBlur={() => onCommitEdit(section)} />
              ) : item}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function BlockRenderer(props) {
  const { block } = props;
  if (block.type === 'table') return <TableBlock {...props} />;
  if (block.type === 'list') return <ListBlock {...props} />;
  return <TextBlock {...props} />;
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
          <strong>{locale === 'en' ? 'Missing Information' : '缂哄け淇℃伅娓呭崟'}</strong>
          <div className='plain-list top-gap'>
            {report.missingInformation.map((item) => <div className='helper-inline' key={item}>{item}</div>)}
          </div>
        </div>
      ) : null}
    </section>
  );
}

export default function StructuredReportView({ issue, locale = 'zh', keepTags = true, sectionCode = null, editable = false, onSectionChange = null }) {
  const report = buildStructuredReport(issue, locale, { keepTags });
  const rows = sectionCode ? report.sections.filter((section) => section.code === sectionCode) : report.sections;
  const [editingCell, setEditingCell] = useState(null);
  const [editingValue, setEditingValue] = useState('');

  useEffect(() => {
    setEditingCell(null);
    setEditingValue('');
  }, [issue, locale, keepTags, sectionCode]);

  const startEdit = (cell, currentValue) => {
    if (!editable) return;
    setEditingCell(cell);
    setEditingValue(String(currentValue || ''));
  };

  const commitEdit = (section) => {
    if (!editable || !editingCell || !onSectionChange) {
      setEditingCell(null);
      setEditingValue('');
      return;
    }
    const nextSection = applyCellEdit(section, editingCell, editingValue);
    onSectionChange(nextSection, editingCell);
    setEditingCell(null);
    setEditingValue('');
  };

  return (
    <div className='structured-report-stack'>
      {rows.map((section) => (
        <article className='structured-section-card' key={section.code}>
          <div className='structured-section-head'>
            <div className='eyebrow'>{section.code}</div>
            <h3>{section.title}</h3>
          </div>
          {editable && isSameCell(editingCell, { sectionCode: section.code, field: 'summary' }) ? (
            <InlineEditor value={editingValue} onChange={setEditingValue} onBlur={() => commitEdit(section)} />
          ) : (
            <p className={`structured-section-summary ${editable ? 'report-cell-editable' : ''}`.trim()} onClick={() => editable && startEdit({ sectionCode: section.code, field: 'summary' }, section.summary || '')}>
              {section.summary}
            </p>
          )}
          <div className='structured-section-blocks'>
            {section.blocks.map((block, blockIndex) => (
              <BlockRenderer
                key={`${section.code}-${block.title}`}
                section={section}
                block={block}
                blockIndex={blockIndex}
                editable={editable}
                editingCell={editingCell}
                editingValue={editingValue}
                onStartEdit={startEdit}
                onChangeEdit={setEditingValue}
                onCommitEdit={commitEdit}
              />
            ))}
          </div>
        </article>
      ))}
    </div>
  );
}
