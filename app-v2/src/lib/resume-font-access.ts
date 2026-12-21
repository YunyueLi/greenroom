export interface LocalFont {
  family: string;
  fullName: string;
  postscriptName: string;
  style: string;
  blob(): Promise<Blob>;
}

export class ResumeFontAccessError extends Error {
  constructor() { super("resume-font-access"); }
}

let pending: Promise<LocalFont[]> | undefined;
/** Start from the export click, before lazy-loading the PDF engine loses user activation. */
export function prepareResumeFontAccess(): Promise<LocalFont[]> {
  if (pending) return pending;
  const query = (window as Window & { queryLocalFonts?: () => Promise<LocalFont[]> }).queryLocalFonts;
  if (!query) return Promise.reject(new ResumeFontAccessError());
  pending = query.call(window).then(fonts => {
    if (!fonts.length) throw new ResumeFontAccessError();
    return fonts;
  }).catch(() => {
    pending = undefined;
    throw new ResumeFontAccessError();
  });
  return pending;
}
