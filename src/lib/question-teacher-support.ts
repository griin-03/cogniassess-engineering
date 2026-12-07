/** Private authoring material. Never include this object in a learner exam payload. */
export type QuestionTeacherSupport = {
  hint: string;
  solution: string;
  teachingNotes: string;
};

export const TEACHER_SUPPORT_LIMITS = { hint: 1200, solution: 8000, teachingNotes: 2400 } as const;

export function getQuestionTeacherSupport(question: unknown, trim = true): QuestionTeacherSupport {
  const q = question && typeof question === "object" ? question as Record<string, unknown> : {};
  const value = q.teacherSupport;
  // An explicitly empty value clears support; do not resurrect a legacy explanation.
  const support = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const clean = (input: unknown, limit: number) => {
    if (typeof input !== "string") return "";
    const text = input.replace(/\[SLASH\]/g, "\\").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").slice(0, limit);
    return trim ? text.trim() : text;
  };
  return {
    hint: clean(support.hint, TEACHER_SUPPORT_LIMITS.hint),
    solution: clean(value === undefined ? q.explanation : support.solution, TEACHER_SUPPORT_LIMITS.solution),
    teachingNotes: clean(support.teachingNotes, TEACHER_SUPPORT_LIMITS.teachingNotes),
  };
}

export function hasCompleteTeacherSupport(question: unknown): boolean {
  return Object.values(getQuestionTeacherSupport(question)).every(Boolean);
}

export const QUESTION_TEACHER_SUPPORT_PROMPT = `
HỖ TRỢ GIÁO VIÊN (BẮT BUỘC CHO TỪNG CÂU):
Mỗi phần tử câu hỏi phải có thêm object "teacherSupport" với đúng ba chuỗi không rỗng:
- "hint": gợi mở cách tiếp cận, 1–2 câu, không nêu ngay đáp án.
- "solution": hướng dẫn giải theo các bước ngắn gọn, kết luận khớp với đáp án đúng. Giải thích vì sao chọn đáp án đó; với Đúng/Sai giải thích từng ý, với trả lời ngắn nêu cách suy ra đáp án.
- "teachingNotes": lỗi học sinh dễ mắc hoặc điểm kiến thức giáo viên cần đối chiếu, cụ thể theo chính câu hỏi này. Không tự nhận nội dung đã được cơ quan giáo dục thẩm định.
Các phần này dành riêng cho giáo viên xem và chỉnh sửa, viết bằng tiếng Việt kể cả khi đề môn Tiếng Anh. Không đưa chúng vào "text", "options" hoặc "correctAnswers".
Tự kiểm tra lời giải với dữ kiện và đáp án trước khi trả về; không bịa nguồn dẫn. Áp dụng cùng quy tắc công thức/JSON như câu hỏi.
Ví dụ cấu trúc bổ sung: "teacherSupport":{"hint":"Phân tích đa thức thành nhân tử.","solution":"Ta có $x^2-5x+6=(x-2)(x-3)$. Suy ra $x=2$ hoặc $x=3$.","teachingNotes":"Đối chiếu dấu của các nghiệm khi phân tích nhân tử."}.
Chỉ xuất JSON, không viết phần giải thích ngoài JSON.`;
