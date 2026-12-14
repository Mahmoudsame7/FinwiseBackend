import { Module } from '@nestjs/common';
import { CategoryService } from './category.service';
import { CategoryController } from './category.controller';
import { UserCategoryController } from './user-category.controller';
import { CategoryRepository } from './category.repository';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { Category } from './entities/category.entity';

@Module({
   imports: [
        TypeOrmModule.forFeature([Category]),
        JwtModule,

   ],
  controllers: [CategoryController, UserCategoryController],
  providers: [CategoryService,CategoryRepository],
  exports: [CategoryService],
})
export class CategoryModule {}
