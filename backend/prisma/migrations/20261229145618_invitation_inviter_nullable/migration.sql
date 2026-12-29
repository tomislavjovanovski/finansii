-- DropForeignKey
ALTER TABLE "HouseholdInvitation" DROP CONSTRAINT "HouseholdInvitation_invitedByMemberId_fkey";

-- AlterTable
ALTER TABLE "HouseholdInvitation" ALTER COLUMN "invitedByMemberId" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "HouseholdInvitation" ADD CONSTRAINT "HouseholdInvitation_invitedByMemberId_fkey" FOREIGN KEY ("invitedByMemberId") REFERENCES "HouseholdMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;
