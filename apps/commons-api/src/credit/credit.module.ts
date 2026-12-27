import { Module } from '@nestjs/common';
import { DatabaseModule } from '~/modules/database';
import { CreditController } from './credit.controller';
import { CreditService } from './credit.service';
import { PeopleCredits } from './people-credits.service';
import { ReferralController } from './referral.controller';
import { ReferralService } from './referral.service';

@Module({
  imports: [DatabaseModule],
  controllers: [CreditController, ReferralController],
  providers: [CreditService, PeopleCredits, ReferralService],
  exports: [CreditService, PeopleCredits],
})
export class CreditModule {}
