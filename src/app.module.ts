import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { ProductModule } from './product/product.module';
import { ConfigModule } from '@nestjs/config';


import Configuration from './Utilities/Configuration';
import DatabaseConfig from './Utilities/DatabaseConfig';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersModule } from './user/user.module';
import { LoginModule } from './login/login.module';
import { AccountModule } from './account/account.module';
import { RefreshTokenModule } from './refresh-token/refresh-token.module';
import { JwtModule } from '@nestjs/jwt';
import { AuthModule } from './auth/auth.module';
import { TransactionModule } from './transaction/transaction.module';
import { CategoryModule } from './category/category.module';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';

function databaseOptions(): TypeOrmModuleOptions {
  const url = process.env.DATABASE_URL;
  const synchronize = process.env.DB_SYNCHRONIZE
    ? process.env.DB_SYNCHRONIZE === 'true'
    : !url;

  if (url) {
    return { type: 'postgres', url, autoLoadEntities: true, synchronize };
  }

  return {
    type: 'postgres',
    host: 'localhost',
    port: 5432,
    username: 'postgres',
    password: process.env.DATABASE_PASSWORD,
    database: 'FinwiseBackend',
    autoLoadEntities: true,
    synchronize,
  };
}

@Module({
  // imports: [ProductModule,ConfigModule.forRoot({
  //   isGlobal: true,
  //   load: [Configuration,DatabaseConfig],
  //   // load: [DatabaseConfig],
  //   envFilePath: 'development.env',
    
  // })],
  
  controllers: [AppController],
  providers: [AppService],
  imports: [  

  ConfigModule.forRoot(),
  // DATABASE_URL set (Neon / hosted): connect with it; SSL comes from `sslmode` in the URL.
  // Otherwise: the local Postgres.
  // synchronize defaults to on only for the local DB; set DB_SYNCHRONIZE=true/false to override.
  // (ConfigModule.forRoot() above has already loaded .env when this runs.)
  TypeOrmModule.forRoot(databaseOptions()),
  
   UsersModule,
   LoginModule,
   AccountModule,
   RefreshTokenModule,
   TransactionModule,
   CategoryModule,
  //  AuthModule,
  ],
})
export class AppModule {}
