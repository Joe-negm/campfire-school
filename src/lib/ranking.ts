import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { UserProfile, WeeklyCertificate } from '../types';

export interface RankedStudent extends UserProfile {
  rank: number;
  tied: boolean;
}

export function assignPlaces<T extends { score: number; questions_solved: number }>(
  list: T[],
): Array<T & { rank: number; tied: boolean }> {
  const sorted = [...list].sort(
    (a, b) => (b.score || 0) - (a.score || 0) || (b.questions_solved || 0) - (a.questions_solved || 0),
  );
  let place = 0;
  let prevScore: number | undefined;
  let prevSolved: number | undefined;

  const out = sorted.map((s) => {
    if (s.score !== prevScore || s.questions_solved !== prevSolved) {
      place += 1;
      prevScore = s.score;
      prevSolved = s.questions_solved;
    }
    return { ...s, rank: place };
  });

  const counts: Record<number, number> = {};
  out.forEach((s) => {
    counts[s.rank] = (counts[s.rank] || 0) + 1;
  });

  return out.map((s) => ({ ...s, tied: counts[s.rank] > 1 }));
}

export function placeWord(n: number): string {
  if (n <= 3) return ['First', 'Second', 'Third'][n - 1];
  const v = n % 100;
  const suf = ['th', 'st', 'nd', 'rd'];
  return `${n}${suf[(v - 20) % 10] || suf[v] || suf[0]}`;
}

async function fetchImageAsPngDataUrl(url: string): Promise<{ dataUrl: string; width: number; height: number } | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image load failed'));
        el.src = objectUrl;
      });
      const canvas = document.createElement('canvas');
      const w = img.naturalWidth || 200;
      const h = img.naturalHeight || 200;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, w, h);
      return { dataUrl: canvas.toDataURL('image/png'), width: w, height: h };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return null;
  }
}

export async function drawCertificatePDF(
  cert: WeeklyCertificate,
  allCerts: WeeklyCertificate[],
): Promise<void> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const isCustom = cert.certificate_type === 'custom' || cert.rank <= 0;
  const tied =
    !isCustom &&
    allCerts.some(
      (x) =>
        x.id !== cert.id &&
        x.week_start === cert.week_start &&
        x.rank === cert.rank &&
        (x.year_group || '') === (cert.year_group || ''),
    );

  doc.setDrawColor(15, 41, 66);
  doc.setLineWidth(3);
  doc.rect(8, 8, W - 16, H - 16);

  doc.setDrawColor(217, 119, 6);
  doc.setLineWidth(0.8);
  doc.rect(11, 11, W - 22, H - 22);

  if (cert.school_logo_url) {
    const logo = await fetchImageAsPngDataUrl(cert.school_logo_url);
    if (logo) {
      const maxH = 22;
      const maxW = 36;
      const ratio = Math.min(maxW / logo.width, maxH / logo.height);
      const drawW = Math.max(8, logo.width * ratio);
      const drawH = Math.max(8, logo.height * ratio);
      doc.addImage(logo.dataUrl, 'PNG', 20, 18, drawW, drawH);
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(100, 116, 139);
  doc.text((cert.school_name || 'CAMPFIRE').toUpperCase(), W / 2, 28, { align: 'center' });

  doc.setFontSize(26);
  doc.setTextColor(15, 41, 66);
  doc.text(isCustom ? cert.title || 'Certificate of Achievement' : 'Certificate of Achievement', W / 2, 46, {
    align: 'center',
  });

  if (cert.year_group) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(13, 148, 136);
    doc.text(cert.year_group, W / 2, 56, { align: 'center' });
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(12);
  doc.setTextColor(100, 116, 139);
  doc.text('This certificate is proudly presented to', W / 2, 72, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(28);
  doc.setTextColor(13, 148, 136);
  doc.text(cert.student_name, W / 2, 92, { align: 'center' });

  if (isCustom) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(13);
    doc.setTextColor(30, 41, 59);
    const reasonText = cert.reason || 'For outstanding dedication, effort, and academic progress.';
    const wrapped = doc.splitTextToSize(reasonText, W - 80);
    doc.text(wrapped, W / 2, 112, { align: 'center' });

    if (cert.school_name) {
      doc.setFontSize(11);
      doc.setTextColor(100, 116, 139);
      doc.text(cert.school_name, W / 2, 142, { align: 'center' });
    }

    doc.setFontSize(10);
    doc.text(`Awarded on ${new Date(cert.week_start).toLocaleDateString()}`, W / 2, 158, {
      align: 'center',
    });
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(12);
    doc.setTextColor(30, 41, 59);
    doc.text(
      `For earning ${tied ? 'shared ' : ''}${placeWord(cert.rank)} place in the weekly challenge${
        cert.year_group ? ` (${cert.year_group})` : ''
      }`,
      W / 2,
      112,
      { align: 'center' },
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(217, 119, 6);
    doc.text(`${cert.questions_solved} questions solved`, W / 2, 128, { align: 'center' });

    if (cert.school_name) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.setTextColor(100, 116, 139);
      doc.text(cert.school_name, W / 2, 142, { align: 'center' });
    }

    doc.setFontSize(10);
    doc.text(
      `Week of ${new Date(cert.week_start).toLocaleDateString()} – ${new Date(cert.week_end).toLocaleDateString()}`,
      W / 2,
      158,
      { align: 'center' },
    );

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(48);
    doc.setTextColor(245, 158, 11);
    doc.text(`#${cert.rank}`, 32, 128);
  }

  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(0.3);
  doc.line(W - 85, H - 32, W - 20, H - 32);

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text(cert.awarded_by_name || 'Platform Owner', W - 52.5, H - 27, { align: 'center' });
  doc.setFont('helvetica', 'normal');
  doc.text(new Date(cert.generated_at).toLocaleDateString(), W - 52.5, H - 22, { align: 'center' });

  const safe = cert.student_name.replace(/[^a-zA-Z0-9]/g, '-');
  doc.save(
    isCustom
      ? `certificate-${safe}-${cert.week_start}.pdf`
      : `certificate-${safe}-rank${cert.rank}-${cert.week_start}.pdf`,
  );
}

export function exportClassDashboardExcel(students: UserProfile[], schoolName?: string): void {
  const ranked = assignPlaces(students);
  const rows = ranked.map((s) => ({
    Rank: s.rank,
    Student: s.full_name,
    Username: s.username || '',
    School: s.school_name || '',
    'Questions Solved': s.questions_solved,
    Score: s.score,
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [{ wch: 6 }, { wch: 26 }, { wch: 18 }, { wch: 28 }, { wch: 16 }, { wch: 10 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Class Dashboard');
  XLSX.writeFile(wb, `class-dashboard-${schoolName || 'class'}-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportClassDashboardPDF(students: UserProfile[], teacherName: string, schoolName?: string): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(15, 41, 66);
  doc.text('Class Dashboard', 14, 20);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text(`Teacher: ${teacherName}`, 14, 28);
  doc.text(`School: ${schoolName || '—'}`, 14, 33);
  doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 38);

  const ranked = assignPlaces(students);
  const body = ranked.map((s) => [s.rank, s.full_name, s.username || '', s.school_name || '', s.questions_solved, s.score]);
  autoTable(doc, {
    startY: 46,
    head: [['Rank', 'Student', 'Username', 'School', 'Solved', 'Score']],
    body,
    theme: 'grid',
    headStyles: { fillColor: [15, 41, 66], textColor: 255, fontStyle: 'bold' },
    styles: { fontSize: 9, cellPadding: 2 },
  });
  doc.save(`class-dashboard-${schoolName || 'class'}-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportJsonToExcel(rows: Record<string, unknown>[], sheetName: string, fileName: string): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), sheetName);
  XLSX.writeFile(wb, fileName);
}
