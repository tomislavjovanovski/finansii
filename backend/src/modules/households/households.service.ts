import type {
  CreateHouseholdInput,
  Currency,
  MembershipDto,
  UpdateHouseholdInput,
} from '@finansii/shared';
import type { AuthMembership, AppContext } from '../../types';
import { ForbiddenError } from '../../shared/errors';
import { writeAudit } from '../audit/audit';
import { seedDefaultCategories } from '../categories/categories.service';
import { can } from './policy';

export class HouseholdService {
  constructor(private readonly ctx: AppContext) {}

  /** Creates a household with the caller as OWNER and makes it the session's active household. */
  async create(
    userId: string,
    sessionId: string,
    input: CreateHouseholdInput,
    ip: string | undefined,
  ): Promise<MembershipDto> {
    return this.ctx.prisma.$transaction(async (tx) => {
      const household = await tx.household.create({
        data: { name: input.name, baseCurrency: input.baseCurrency },
      });
      const member = await tx.householdMember.create({
        data: { householdId: household.id, userId, role: 'OWNER' },
      });
      await seedDefaultCategories(tx, household.id);
      await tx.session.update({
        where: { id: sessionId },
        data: { activeHouseholdId: household.id },
      });
      await writeAudit(tx, this.ctx.config.sessionSecret, {
        action: 'households.create',
        entityType: 'Household',
        entityId: household.id,
        householdId: household.id,
        actorUserId: userId,
        ip,
      });
      return {
        memberId: member.id,
        role: member.role,
        household: {
          id: household.id,
          name: household.name,
          baseCurrency: household.baseCurrency as Currency,
          isDemo: household.isDemo,
        },
      };
    });
  }

  async rename(
    actor: AuthMembership,
    userId: string,
    input: UpdateHouseholdInput,
    ip: string | undefined,
  ): Promise<MembershipDto> {
    if (!can(actor.role, 'household:update')) throw new ForbiddenError();
    const household = await this.ctx.prisma.household.update({
      where: { id: actor.household.id },
      data: { name: input.name },
    });
    await writeAudit(this.ctx.prisma, this.ctx.config.sessionSecret, {
      action: 'households.update',
      entityType: 'Household',
      entityId: household.id,
      householdId: household.id,
      actorUserId: userId,
      ip,
    });
    return {
      memberId: actor.memberId,
      role: actor.role,
      household: {
        id: household.id,
        name: household.name,
        baseCurrency: household.baseCurrency as Currency,
        isDemo: household.isDemo,
      },
    };
  }
}
