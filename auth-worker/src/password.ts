import { compare } from "bcryptjs";
import { hashPassword, verifyPassword } from "better-auth/crypto";

export const passwordAdapter = {
  hash: hashPassword,
  async verify({ hash, password }: { hash: string; password: string }): Promise<boolean> {
    // Imported Supabase credentials must keep their original cost and UTF-8
    // behavior; new passwords use Better Auth's maintained default algorithm.
    if (/^\$2[aby]\$\d{2}\$/.test(hash)) return compare(password, hash);
    return verifyPassword({ hash, password });
  },
};
