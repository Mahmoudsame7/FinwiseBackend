import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { CategoryService } from './category.service';
import { CreateCategoryDto, CreateCategorySchema, UpdateCategoryDto } from './dto/create-category.dto';
import { ValidationPipe } from '../Utilities/validation.pipe';
import { Authorize } from '../Utilities/Guards/authorize.guard';
import { User } from '../Utilities/user.decorator';

/** CRUD for the caller's own categories. App defaults stay under /category. */
@Controller('user-category')
@UseGuards(Authorize)
export class UserCategoryController {
  constructor(private readonly categoryService: CategoryService) {}

  @HttpCode(200)
  @Post()
  create(@User('userId') userId: string, @Body(new ValidationPipe(CreateCategorySchema)) dto: CreateCategoryDto) {
    return this.categoryService.createForUser(userId, dto);
  }

  // Defaults + own categories, for a picker. Declared before ':id'.
  @Get('available')
  findAvailable(@User('userId') userId: string) {
    return this.categoryService.findAvailableForUser(userId);
  }

  @Get()
  findAll(@User('userId') userId: string) {
    return this.categoryService.findAllForUser(userId);
  }

  @Get(':id')
  findOne(@User('userId') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.categoryService.findOneForUser(userId, id);
  }

  @HttpCode(200)
  @Patch(':id')
  update(
    @User('userId') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ValidationPipe(CreateCategorySchema)) dto: UpdateCategoryDto,
  ) {
    return this.categoryService.updateForUser(userId, id, dto);
  }

  @HttpCode(200)
  @Delete(':id')
  remove(@User('userId') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.categoryService.removeForUser(userId, id);
  }
}
