import {
  CURRENCY_EXPONENTS,
  type AccountDto,
  type CreateAccountInput,
  type Currency,
  type UpdateAccountInput,
} from '@finansii/shared';
import { Prisma } from '../../db';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../shared/errors';
import type { AppContext, AuthMembership } from '../../types';
import { writeAudit } from '../audit/audit';
import { can, canChangeVisibility, canModifyAccount, canViewAccount } from '../households/policy';
import { AccountsRepository, type AccountRecord } from './accounts.repository';

interface Caller {
  userId: string;
  membership: AuthMembership;
  ip: string | undefined;
}

export function toAccountDto(account: AccountRecord): AccountDto {
  const currency = account.currency as Currency;
  return {
    id: account.id,
    name: account.name,
    type: account.type,
    currency,
    bank: {
      id: account.bank.id,
      code: account.bank.code,
      name: account.bank.name,
      country: account.bank.country,
    },
    ownerMemberId: account.ownerMemberId,
    ownerName: account.owner.user.displayName,
    ibanLast4: account.ibanLast4,
    openingBalance: {
      amount: account.openingBalance.toFixed(CURRENCY_EXPONENTS[currency]),
      currency,
    },
    openingBalanceDate: account.openingBalanceDate?.toISOString().slice(0, 10) ?? null,
    visibility: account.visibility,
    isArchived: account.isArchived,
    isDemo: account.isDemo,
    createdAt: account.createdAt.toISOString(),
  };
}

export class AccountsService {
  private readonly repo: AccountsRepository;

  constructor(private readonly ctx: AppContext) {
    this.repo = new AccountsRepository(ctx.prisma);
  }

  private audit(
    caller: Caller,
    action: string,
    accountId: string,
    metadata?: Prisma.InputJsonObject,
  ) {
    return writeAudit(this.ctx.prisma, this.ctx.config.sessionSecret, {
      action,
      entityType: 'BankAccount',
      entityId: accountId,
      householdId: caller.membership.household.id,
      actorUserId: caller.userId,
      metadata,
      ip: caller.ip,
    });
  }

  async list(caller: Caller, includeArchived: boolean): Promise<AccountDto[]> {
    const { role, household, memberId } = caller.membership;
    if (!can(role, 'accounts:read')) throw new ForbiddenError();
    const accounts = await this.repo.list(household.id, memberId, includeArchived);
    return accounts.map(toAccountDto);
  }

  async get(caller: Caller, accountId: string): Promise<AccountDto> {
    const { household, memberId } = caller.membership;
    const account = await this.repo.findVisible(household.id, memberId, accountId);
    if (!account) throw new NotFoundError('Account not found.');
    return toAccountDto(account);
  }

  async create(caller: Caller, input: CreateAccountInput): Promise<AccountDto> {
    const { role, household, memberId } = caller.membership;
    if (!can(role, 'accounts:create')) throw new ForbiddenError();

    const ownerMemberId = input.ownerMemberId ?? memberId;
    if (ownerMemberId !== memberId) {
      if (role !== 'OWNER' && role !== 'ADMIN') {
        throw new ForbiddenError('Only owners and admins can create accounts for other members.');
      }
      if (input.visibility !== 'SHARED') {
        throw new ValidationError([
          { path: 'visibility', message: 'Accounts owned by another member must be shared.' },
        ]);
      }
      if (!(await this.repo.findMember(household.id, ownerMemberId))) {
        throw new ValidationError([
          { path: 'ownerMemberId', message: 'Member not found in this household.' },
        ]);
      }
    }
    if (!(await this.repo.findBank(input.bankId))) {
      throw new ValidationError([{ path: 'bankId', message: 'Unknown bank.' }]);
    }

    try {
      const account = await this.repo.create({
        householdId: household.id,
        ownerMemberId,
        bankId: input.bankId,
        name: input.name,
        type: input.type,
        currency: input.currency,
        ibanLast4: input.ibanLast4 ?? null,
        openingBalance: new Prisma.Decimal(input.openingBalance),
        openingBalanceDate: input.openingBalanceDate
          ? new Date(`${input.openingBalanceDate}T00:00:00Z`)
          : null,
        visibility: input.visibility,
      });
      await this.audit(caller, 'accounts.created', account.id, {
        type: input.type,
        currency: input.currency,
        visibility: input.visibility,
      });
      return toAccountDto(account);
    } catch (error) {
      throw this.translate(error);
    }
  }

  async update(caller: Caller, accountId: string, input: UpdateAccountInput): Promise<AccountDto> {
    const { role, household, memberId } = caller.membership;
    const actor = { memberId, role };
    const existing = await this.repo.findVisible(household.id, memberId, accountId);
    if (!existing || !canViewAccount(actor, existing))
      throw new NotFoundError('Account not found.');
    if (!canModifyAccount(actor, existing)) throw new ForbiddenError();
    if (input.visibility !== undefined && input.visibility !== existing.visibility) {
      if (!canChangeVisibility(actor, existing)) {
        throw new ForbiddenError('Only the account owner can change its visibility.');
      }
    }

    try {
      await this.repo.update(household.id, existing.id, {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.ibanLast4 !== undefined ? { ibanLast4: input.ibanLast4 } : {}),
        ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
        ...(input.isArchived !== undefined ? { isArchived: input.isArchived } : {}),
      });
    } catch (error) {
      throw this.translate(error);
    }
    await this.audit(caller, 'accounts.updated', existing.id, { fields: Object.keys(input) });
    return this.get(caller, accountId);
  }

  /** Soft delete: the row stays for audit/history but disappears from every listing. */
  async remove(caller: Caller, accountId: string): Promise<void> {
    const { role, household, memberId } = caller.membership;
    const actor = { memberId, role };
    const existing = await this.repo.findVisible(household.id, memberId, accountId);
    if (!existing) throw new NotFoundError('Account not found.');
    if (!canModifyAccount(actor, existing)) throw new ForbiddenError();
    await this.repo.update(household.id, existing.id, { deletedAt: new Date(), isArchived: true });
    await this.audit(caller, 'accounts.deleted', existing.id);
  }

  private translate(error: unknown): unknown {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return new ConflictError('ACCOUNT_NAME_TAKEN', 'An account with this name already exists.');
    }
    return error;
  }
}
