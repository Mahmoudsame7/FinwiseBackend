import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { UsersRepository } from './user.repository';
import { UpdateUserDto,CreateUserDto, ChangePasswordDto } from './dto/create-user.dto';
import { JwtService } from '@nestjs/jwt';
import { RefreshTokenService } from '../refresh-token/refresh-token.service';
import { REFRESH_TOKEN_EXPIRES_IN, REFRESH_TOKEN_TTL_MS } from '../refresh-token/refresh-token.constants';
import { randomUUID } from 'crypto';



@Injectable()
export class UsersService {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly jwtService: JwtService,
    private readonly refreshTokenService: RefreshTokenService

  ) {}

  

  async findById(id: string) {
    const user = await this.usersRepository.findById(id);

    if (!user) {
      throw new NotFoundException('User not found');
    }
    let {password,...safe} = user
    return safe;
  }

  async findByEmail(email: string) {

    const user = await this.usersRepository.findByEmail(email.toLowerCase())
      
    return user;
  }

  async createUser(createUserDto: CreateUserDto) {
    const existingUser = await this.usersRepository.findByEmail(createUserDto.email);

    if (existingUser) {
      throw new ConflictException('Email already exists');
    }


    const passwordHash = await bcrypt.hash(
      createUserDto.password,
      12,
    );

    let createdUser = await this.usersRepository.create({
      email: createUserDto.email.toLowerCase(),
      password: passwordHash,
      firstName: createUserDto.firstName,
      lastName: createUserDto.lastName,
      mobileNumber: createUserDto.mobileNumber,
      dateOfBirth: createUserDto.dateOfBirth,
    });

    const tokens = await this.issueTokens(createdUser.id, createdUser.email);
    let {password , ...safe} = createdUser
    return  { user: safe, ...tokens };
  }

  /**
   * Checks the current password, stores the new hash, and logs the user out of every
   * other device (all refresh tokens revoked). Returns a fresh token pair for this one.
   */
  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.usersRepository.findById(userId);

    if (!user) {
      throw new NotFoundException('User not found');
    }

    const matches = await bcrypt.compare(dto.currentPassword, user.password);
    if (!matches) {
      throw new BadRequestException('Current password is incorrect');
    }

    const passwordHash = await bcrypt.hash(dto.newPassword, 12);
    await this.usersRepository.update(userId, { password: passwordHash });

    await this.refreshTokenService.revokeAllForUser(userId);
    const tokens = await this.issueTokens(user.id, user.email);

    return { message: 'Password changed', ...tokens };
  }

  private async issueTokens(userId: string, email: string) {
    const accessToken = this.jwtService.sign({ userId, email }, { secret: process.env.JWT_SECRET });
    const refreshToken = this.jwtService.sign({ userId, email }, { expiresIn: REFRESH_TOKEN_EXPIRES_IN, jwtid: randomUUID(), secret: process.env.JWT_REFRESH_SECRET });

    await this.refreshTokenService.create({ userId, refreshToken, expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS) });

    return { accessToken, refreshToken };
  }



async updateUser(
  id: string,
  data: UpdateUserDto,
){
  const existingUser = await this.usersRepository.findById(id);

  if (!existingUser) {
    throw new NotFoundException('User not found');
  }

  // Emails are stored lowercase (see createUser).
  if (data.email) {
    data = { ...data, email: data.email.toLowerCase() };
  }

  if (
    data.email &&
    data.email !== existingUser.email
  ) {
    const userWithEmail =
      await this.usersRepository.findByEmail(data.email);

    if (userWithEmail) {
      throw new ConflictException('Email already exists');
    }
  }

  const updatedUser = await this.usersRepository.update(
    id,
    data,
  );

  if (!updatedUser) {
    throw new NotFoundException('User not found');
  }

  const {password,...safe} = updatedUser;
  return safe;
}

  
}