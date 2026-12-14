import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { CategoryController } from './category.controller';
import { UserCategoryController } from './user-category.controller';
import { CategoryService } from './category.service';

describe('Category controllers', () => {
  let module: TestingModule;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      controllers: [CategoryController, UserCategoryController],
      providers: [
        { provide: CategoryService, useValue: {} },
        { provide: JwtService, useValue: {} },
      ],
    }).compile();
  });

  it('should be defined', () => {
    expect(module.get(CategoryController)).toBeDefined();
    expect(module.get(UserCategoryController)).toBeDefined();
  });
});
