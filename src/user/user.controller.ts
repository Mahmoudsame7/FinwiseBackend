import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
  UsePipes
} from '@nestjs/common';

import { UsersService } from './user.service';
import { CreateUserDto, createUserSchema, UpdateUserDto } from './dto/create-user.dto';
import { ValidationPipe } from '../Utilities/validation.pipe';
import { Authorize } from 'src/Utilities/Guards/authorize.guard';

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
    @Param('id') id: string,
  ) {
    return this.usersService.findById(id);
  }

  @Patch(':id')
  updateUser(
    @Param('id') id: string,
    @Body() updateUserDto: UpdateUserDto,
  ) {
    // Implement the update logic here
    return this.usersService.updateUser(id, updateUserDto);
  }

}