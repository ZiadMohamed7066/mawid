import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { CurrentUser, Roles, type AuthUser } from '../auth/decorators.js';
import {
  createStaffSchema,
  timeOffSchema,
  workingHoursSchema,
  type CreateStaffInput,
  type TimeOffInput,
  type WorkingHoursInput,
} from './staff.schemas.js';
import { StaffService } from './staff.service.js';

@Controller('staff')
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.staff.list(user.tenantId);
  }

  @Post()
  @Roles(['OWNER', 'ADMIN'])
  create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createStaffSchema }) body: CreateStaffInput,
  ) {
    return this.staff.create(user.tenantId, body);
  }

  @Put(':id/working-hours')
  @Roles(['OWNER', 'ADMIN'])
  setWorkingHours(
    @CurrentUser() user: AuthUser,
    @Param('id') staffId: string,
    @Body({ schema: workingHoursSchema }) body: WorkingHoursInput,
  ) {
    return this.staff.setWorkingHours(user.tenantId, staffId, body);
  }

  @Post(':id/time-off')
  @Roles(['OWNER', 'ADMIN'])
  addTimeOff(
    @CurrentUser() user: AuthUser,
    @Param('id') staffId: string,
    @Body({ schema: timeOffSchema }) body: TimeOffInput,
  ) {
    return this.staff.addTimeOff(user.tenantId, staffId, body);
  }

  @Delete(':id/time-off/:offId')
  @Roles(['OWNER', 'ADMIN'])
  removeTimeOff(
    @CurrentUser() user: AuthUser,
    @Param('id') staffId: string,
    @Param('offId') id: string,
  ) {
    return this.staff.removeTimeOff(user.tenantId, staffId, id);
  }
}
