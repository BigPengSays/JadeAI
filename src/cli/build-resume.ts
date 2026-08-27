import type { ParsedResume } from '@/lib/ai/parse-schema';
import type { ResumeWithSections } from '@/app/api/resume/[id]/export/utils';

type SectionInput = {
  id: string;
  resumeId: string;
  type: string;
  title: string;
  sortOrder: number;
  visible: boolean;
  content: unknown;
  createdAt: Date;
  updatedAt: Date;
};

/** Convert ParsedResume → in-memory ResumeWithSections (no DB). */
export function parsedToResume(
  parsed: ParsedResume,
  opts: { title?: string; template?: string; language?: string } = {}
): ResumeWithSections {
  const resumeId = crypto.randomUUID();
  const language = opts.language || 'zh';
  const isEn = language === 'en';
  const now = new Date();
  const sections: SectionInput[] = [];
  let order = 0;

  const push = (type: string, title: string, content: unknown) => {
    sections.push({
      id: crypto.randomUUID(),
      resumeId,
      type,
      title,
      sortOrder: order++,
      visible: true,
      content,
      createdAt: now,
      updatedAt: now,
    });
  };

  push('personal_info', isEn ? 'Personal Info' : '个人信息', {
    fullName: parsed.personalInfo?.fullName || '',
    jobTitle: parsed.personalInfo?.jobTitle || '',
    age: parsed.personalInfo?.age || '',
    gender: parsed.personalInfo?.gender || '',
    politicalStatus: parsed.personalInfo?.politicalStatus || '',
    ethnicity: parsed.personalInfo?.ethnicity || '',
    hometown: parsed.personalInfo?.hometown || '',
    maritalStatus: parsed.personalInfo?.maritalStatus || '',
    yearsOfExperience: parsed.personalInfo?.yearsOfExperience || '',
    educationLevel: parsed.personalInfo?.educationLevel || '',
    email: parsed.personalInfo?.email || '',
    phone: parsed.personalInfo?.phone || '',
    wechat: parsed.personalInfo?.wechat || '',
    location: parsed.personalInfo?.location || '',
    website: parsed.personalInfo?.website || '',
    linkedin: parsed.personalInfo?.linkedin || '',
    github: parsed.personalInfo?.github || '',
  });

  if (parsed.summary) {
    push('summary', isEn ? 'Summary' : '个人简介', { text: parsed.summary });
  }

  if (parsed.workExperience?.length) {
    push('work_experience', isEn ? 'Work Experience' : '工作经历', {
      items: parsed.workExperience.map((w) => ({
        id: crypto.randomUUID(),
        company: w.company,
        position: w.position,
        location: w.location || '',
        startDate: w.startDate,
        endDate: w.endDate,
        current: w.current,
        description: w.description,
        technologies: [],
        highlights: w.highlights || [],
      })),
    });
  }

  if (parsed.education?.length) {
    push('education', isEn ? 'Education' : '教育背景', {
      items: parsed.education.map((e) => ({
        id: crypto.randomUUID(),
        institution: e.institution,
        degree: e.degree,
        field: e.field || '',
        location: e.location || '',
        startDate: e.startDate,
        endDate: e.endDate,
        gpa: e.gpa || '',
        highlights: e.highlights || [],
      })),
    });
  }

  if (parsed.skills?.length) {
    push('skills', isEn ? 'Skills' : '技能特长', {
      categories: parsed.skills.map((s) => ({
        id: crypto.randomUUID(),
        name: s.name,
        skills: s.skills,
      })),
    });
  }

  if (parsed.projects?.length) {
    push('projects', isEn ? 'Projects' : '项目经历', {
      items: parsed.projects.map((p) => ({
        id: crypto.randomUUID(),
        name: p.name,
        url: p.url || '',
        startDate: p.startDate || '',
        endDate: p.endDate || '',
        description: p.description,
        technologies: p.technologies || [],
        highlights: p.highlights || [],
      })),
    });
  }

  if (parsed.certifications?.length) {
    push('certifications', isEn ? 'Certifications' : '资格证书', {
      items: parsed.certifications.map((c) => ({
        id: crypto.randomUUID(),
        name: c.name,
        issuer: c.issuer,
        date: c.date,
        url: c.url || '',
      })),
    });
  }

  if (parsed.languages?.length) {
    push('languages', isEn ? 'Languages' : '语言能力', {
      items: parsed.languages.map((l) => ({
        id: crypto.randomUUID(),
        language: l.language,
        proficiency: l.proficiency,
      })),
    });
  }

  const title =
    opts.title ||
    (parsed.personalInfo?.fullName
      ? `${parsed.personalInfo.fullName}的简历`
      : '未命名简历');

  return {
    id: resumeId,
    userId: 'cli',
    title,
    template: opts.template || 'classic',
    themeConfig: {},
    isDefault: false,
    language,
    shareToken: null,
    isPublic: false,
    sharePassword: null,
    viewCount: 0,
    createdAt: now,
    updatedAt: now,
    sections,
  } as ResumeWithSections;
}

/** Load a JadeAI-exported resume JSON (has sections[]) into ResumeWithSections. */
export function loadJadeJson(data: unknown): ResumeWithSections | null {
  if (!data || typeof data !== 'object') return null;
  const obj = data as Record<string, unknown>;
  if (!Array.isArray(obj.sections)) return null;
  const now = new Date();
  return {
    id: String(obj.id || crypto.randomUUID()),
    userId: String(obj.userId || 'cli'),
    title: String(obj.title || '未命名简历'),
    template: String(obj.template || 'classic'),
    themeConfig: obj.themeConfig ?? {},
    isDefault: Boolean(obj.isDefault),
    language: String(obj.language || 'zh'),
    shareToken: (obj.shareToken as string) || null,
    isPublic: Boolean(obj.isPublic),
    sharePassword: (obj.sharePassword as string) || null,
    viewCount: Number(obj.viewCount || 0),
    createdAt: obj.createdAt ? new Date(String(obj.createdAt)) : now,
    updatedAt: obj.updatedAt ? new Date(String(obj.updatedAt)) : now,
    sections: (obj.sections as SectionInput[]).map((s, i) => ({
      id: s.id || crypto.randomUUID(),
      resumeId: String(obj.id || 'cli'),
      type: s.type,
      title: s.title,
      sortOrder: s.sortOrder ?? i,
      visible: s.visible !== false,
      content: s.content,
      createdAt: now,
      updatedAt: now,
    })),
  } as ResumeWithSections;
}
