import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
  UsePipes
} from '@nestjs/common';

import { UsersService } from './user.service';
import { ChangePasswordDto, changePasswordSchema, CreateUserDto, createUserSchema, UpdateUserDto, updateUserSchema } from './dto/create-user.dto';
import { ValidationPipe } from '../Utilities/validation.pipe';
import { Authorize } from '../Utilities/Guards/authorize.guard';
import { User } from '../Utilities/user.decorator';

@Controller('users')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
  ) {}

  @Post()
  @UsePipes(new ValidationPipe(createUserSchema))
  createUser(@Body() createUserDto: CreateUserDto) {
    return this.usersService.createUser(createUserDto);
  }

  @Get(':id')
  @UseGuards(Authorize)
  findById(
    @User('userId') callerId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    assertSelf(callerId, id);
    return this.usersService.findById(id);
  }

  // Declared before PATCH ':id'. The id must be the caller's own (from the access token).
  @HttpCode(200)
  @Patch('change-password/:id')
  @UseGuards(Authorize)
  changePassword(
    @User('userId') callerId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ValidationPipe(changePasswordSchema)) dto: ChangePasswordDto,
  ) {
    assertSelf(callerId, id);
    return this.usersService.changePassword(id, dto);
  }

  // Profile fields only; the password changes through PATCH ':id/password'.
  @HttpCode(200)
  @Patch(':id')
  @UseGuards(Authorize)
  updateUser(
    @User('userId') callerId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ValidationPipe(updateUserSchema)) updateUserDto: UpdateUserDto,
  ) {
    assertSelf(callerId, id);
    return this.usersService.updateUser(id, updateUserDto);
  }

}

/** A user can only read or change their own record: :id must match the access token's userId. */
function assertSelf(callerId: string, id: string) {
  if (id !== callerId) {
    throw new ForbiddenException('You can only access your own account');
  }
}