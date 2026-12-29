import { z } from 'zod';
import { assignableRoleSchema, currencySchema } from './common';

const householdName = z.string().trim().min(1, 'Name is required').max(80);

export const createHouseholdSchema = z.strictObject({
  name: householdName,
  baseCurrency: currencySchema.default('MKD'),
});
export type CreateHouseholdInput = z.infer<typeof createHouseholdSchema>;

export const updateHouseholdSchema = z.strictObject({
  name: householdName,
});
export type UpdateHouseholdInput = z.infer<typeof updateHouseholdSchema>;

export const inviteMemberSchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email('Enter a valid email address')),
  role: assignableRoleSchema,
});
export type InviteMemberInput = z.infer<typeof inviteMemberSchema>;

export const updateMemberSchema = z.strictObject({
  role: assignableRoleSchema,
});
export type UpdateMemberInput = z.infer<typeof updateMemberSchema>;

export const acceptInvitationSchema = z.strictObject({
  inviteToken: z.string().min(20).max(200),
});
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;
