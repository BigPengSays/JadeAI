import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TEMPLATES } from '@/lib/constants';
import type { ResumeWithSections } from '@/app/api/resume/[id]/export/utils';

export type RenderFormat = 'pdf' | 'docx' | 'html' | 'json';

export interface RenderOptions {
  outDir: string;
  formats: RenderFormat[];
  templates?: string[];
  basename?: string;
  fitOnePage?: boolean;
}

export async function renderAllTemplates(
  resume: ResumeWithSections,
  options: RenderOptions
): Promise<{ ok: number; fail: number; files: string[] }> {
  // Lazy-load heavy export modules after env (SQLITE_PATH) is set by main.
  const { generateHtml } = await import('@/app/api/resume/[id]/export/builders');
  const { generateDocxBuffer } = await import('@/app/api/resume/[id]/export/docx');
  const { generatePdf } = await import('@/lib/pdf/generate-pdf');

  const templates = options.templates?.length
    ? options.templates
    : [...TEMPLATES];
  const base = options.basename || sanitize(resume.title || 'resume');
  mkdirSync(options.outDir, { recursive: true });

  let ok = 0;
  let fail = 0;
  const files: string[] = [];

  for (const template of templates) {
    const current: ResumeWithSections = { ...resume, template };
    process.stdout.write(`  ${template.padEnd(14)}`);

    for (const format of options.formats) {
      const outPath = join(options.outDir, `${base}-${template}.${format}`);
      try {
        if (format === 'json') {
          writeFileSync(outPath, JSON.stringify(current, null, 2), 'utf8');
        } else if (format === 'html') {
          const html = await generateHtml(current, false);
          writeFileSync(outPath, html, 'utf8');
        } else if (format === 'docx') {
          const buf = await generateDocxBuffer(current);
          writeFileSync(outPath, buf);
        } else if (format === 'pdf') {
          const html = await generateHtml(current, true);
          const buf = await generatePdf(html, { fitOnePage: options.fitOnePage });
          writeFileSync(outPath, buf);
        }
        process.stdout.write(`${format}:OK `);
        ok++;
        files.push(outPath);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        process.stdout.write(`${format}:FAIL(${msg.slice(0, 60)}) `);
        fail++;
      }
    }
    process.stdout.write('\n');
  }

  return { ok, fail, files };
}

function sanitize(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '').slice(0, 80) || 'resume';
}
