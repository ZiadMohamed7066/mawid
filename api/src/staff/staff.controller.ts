import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import { CurrentUser, Roles, type AuthUser } from '../auth/decorators.js';
import {
  createStaffSchema,
  workingHoursSchema,
  type CreateStaffInput,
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
}
