import { Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { LoginRequestDto } from './dto/loginRequest.dto';
import * as bcrypt from 'bcrypt';
import { UsersService } from '../user/user.service';
import { RefreshTokenService } from '../refresh-token/refresh-token.service';
import { JwtService } from '@nestjs/jwt';
import { RefreshRefreshTokenDto } from '../refresh-token/dto/refresh-refresh-token.dto';
import { REFRESH_TOKEN_EXPIRES_IN, REFRESH_TOKEN_TTL_MS } from '../refresh-token/refresh-token.constants';
import { randomUUID } from 'crypto';


const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 12);

@Injectable()
export class LoginService {

  constructor(private readonly usersService: UsersService,private readonly jwtService: JwtService,private readonly refreshTokenService: RefreshTokenService) {}
  
  async login(loginDto: LoginRequestDto) {
     
    const user = await this.usersService.findByEmail(loginDto.email);
    const passwordMatch = await bcrypt.compare(loginDto.password, user?.password ?? DUMMY_HASH);

    if (!user || !passwordMatch) {
      throw new UnauthorizedException('Invalid credentials');
    }
        

    const accessToken = this.jwtService.sign({ userId: user.id,email: user.email},{secret: process.env.JWT_SECRET,expiresIn: '30m' });
    const refreshToken = this.jwtService.sign({ userId: user.id,email: user.email }, { expiresIn: REFRESH_TOKEN_EXPIRES_IN, jwtid: randomUUID(), secret: process.env.JWT_REFRESH_SECRET });

    await this.refreshTokenService.create({ userId: user.id, refreshToken: refreshToken, expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS) });
    let {password , ...safe} = user
    return  { user: safe, accessToken: accessToken, refreshToken: refreshToken };
  }

  async refreshToken(userId: string, refreshToken: string) {

    console.log('Received Refresh Token:', refreshToken);
    console.log('User ID:', userId);

    const user = await this.usersService.findById(userId);

    if (!user) {
      throw new UnauthorizedException('User no longer exists');
    }

    // Each refresh token works once: deleting its row is the check. If two requests send the
    // same token, only one delete succeeds; the other (or a replayed token) gets 401.
    const consumed = await this.refreshTokenService.consume(userId, refreshToken);

    if (!consumed) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const accessToken = this.jwtService.sign({ userId: user.id,email: user.email },{secret: process.env.JWT_SECRET,expiresIn: '30m' });
    const newRefreshToken = this.jwtService.sign({ userId: user.id,email: user.email }, { expiresIn: REFRESH_TOKEN_EXPIRES_IN, jwtid: randomUUID(), secret: process.env.JWT_REFRESH_SECRET });

    console.log('New Refresh Token:', newRefreshToken);
    await this.refreshTokenService.create({ userId: user.id, refreshToken: newRefreshToken, expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS) });


    return  {  accessToken: accessToken, refreshToken: newRefreshToken };
  }
  
}
