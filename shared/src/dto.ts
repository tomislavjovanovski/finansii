import type { AccountType, AccountVisibility, Currency, HouseholdRole, MoneyDto } from './common';

export interface UserDto {
  id: string;
  email: string;
  displayName: string;
}

export interface HouseholdDto {
  id: string;
  name: string;
  baseCurrency: Currency;
  isDemo: boolean;
}

export interface MembershipDto {
  memberId: string;
  household: HouseholdDto;
  role: HouseholdRole;
}

export interface MeDto {
  user: UserDto;
  memberships: MembershipDto[];
  activeHouseholdId: string | null;
  /** Anti-CSRF token; send as `X-CSRF-Token` on every state-changing request. Keep in memory only. */
  csrfToken: string;
}

export interface MemberDto {
  id: string;
  userId: string;
  email: string;
  displayName: string;
  role: HouseholdRole;
  joinedAt: string;
}

export interface InvitationDto {
  id: string;
  email: string;
  role: HouseholdRole;
  expiresAt: string;
  createdAt: string;
}

export interface CreatedInvitationDto extends InvitationDto {
  /** Shown once at creation. Email delivery is not implemented in Phase 1. */
  inviteToken: string;
}

export interface BankDto {
  id: string;
  code: string;
  name: string;
  country: string;
}

export interface AccountDto {
  id: string;
  name: string;
  type: AccountType;
  currency: Currency;
  bank: BankDto;
  ownerMemberId: string;
  ownerName: string;
  ibanLast4: string | null;
  openingBalance: MoneyDto;
  openingBalanceDate: string | null;
  visibility: AccountVisibility;
  isArchived: boolean;
  isDemo: boolean;
  createdAt: string;
}

export interface SessionDto {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  current: boolean;
}

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  code: string;
  detail?: string;
  errors?: { path: string; message: string }[];
  requestId?: string;
}
