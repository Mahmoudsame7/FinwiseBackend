import { z } from 'zod';

export const createUserSchema = z.object({
  firstName: z.string(),
  lastName: z.string(),
  email: z.string().email(),
  password: z.string().min(8),
  mobileNumber: z.string().regex(/^\+?[1-9]\d{1,14}$/), // E.164 format
  dateOfBirth: z.coerce.date()
});

// Profile update: no password here (PATCH /users/:id/password checks the current one).
// Unknown keys (id, password, …) are stripped by Zod, so they never reach the entity.
export const updateUserSchema = createUserSchema.omit({ password: true }).partial();

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8).max(72), // bcrypt ignores bytes past 72
  })
  .refine((d) => d.currentPassword !== d.newPassword, {
    message: 'New password must be different from the current one',
    path: ['newPassword'],
  });

export type CreateUserDto = z.infer<typeof createUserSchema>;
export type UpdateUserDto = z.infer<typeof updateUserSchema>;
export type ChangePasswordDto = z.infer<typeof changePasswordSchema>;