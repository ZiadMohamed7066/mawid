import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { CurrentUser, Roles, type AuthUser } from '../auth/decorators.js';
import {
  createServiceSchema,
  updateServiceSchema,
  type CreateServiceInput,
  type UpdateServiceInput,
} from './services.schemas.js';
import { ServicesService } from './services.service.js';

@Controller('services')
export class ServicesController {
  constructor(private readonly services: ServicesService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.services.list(user.tenantId);
  }

  @Post()
  @Roles(['OWNER', 'ADMIN'])
  create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createServiceSchema }) body: CreateServiceInput,
  ) {
    return this.services.create(user.tenantId, body);
  }

  @Patch(':id')
  @Roles(['OWNER', 'ADMIN'])
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body({ schema: updateServiceSchema }) body: UpdateServiceInput,
  ) {
    return this.services.update(user.tenantId, id, body);
  }

  @Delete(':id')
  @Roles(['OWNER', 'ADMIN'])
  @HttpCode(204)
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.services.remove(user.tenantId, id);
  }
}
