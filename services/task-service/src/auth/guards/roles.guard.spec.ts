import { Test, TestingModule } from '@nestjs/testing';
import { Reflector } from '@nestjs/core';
import { ForbiddenException } from '@nestjs/common';
import { RolesGuard } from './roles.guard';

describe('RolesGuard', () => {
  let rolesGuard: RolesGuard;
  let reflector: jest.Mocked<Reflector>;

  beforeEach(async () => {
    const mockReflector = {
      getAllAndOverride: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RolesGuard,
        { provide: Reflector, useValue: mockReflector },
      ],
    }).compile();

    rolesGuard = module.get<RolesGuard>(RolesGuard);
    reflector = module.get(Reflector);
  });

  describe('canActivate', () => {
    it('should return true if no roles are required', () => {
      reflector.getAllAndOverride.mockReturnValue(undefined);

      const mockContext = {
        getHandler: () => {},
        getClass: () => {},
        switchToHttp: () => ({
          getRequest: () => ({
            user: { userId: '123', role: 'MEMBER' },
          }),
        }),
      } as any;

      const result = rolesGuard.canActivate(mockContext);
      expect(result).toBe(true);
    });

    it('should throw ForbiddenException if user has MEMBER role but ADMIN is required', () => {
      reflector.getAllAndOverride.mockReturnValue(['ADMIN']);

      const mockContext = {
        getHandler: () => {},
        getClass: () => {},
        switchToHttp: () => ({
          getRequest: () => ({
            user: { userId: '123', role: 'MEMBER' },
          }),
        }),
      } as any;

      expect(() => rolesGuard.canActivate(mockContext)).toThrow(ForbiddenException);
    });

    it('should return true if user has ADMIN role and ADMIN is required', () => {
      reflector.getAllAndOverride.mockReturnValue(['ADMIN']);

      const mockContext = {
        getHandler: () => {},
        getClass: () => {},
        switchToHttp: () => ({
          getRequest: () => ({
            user: { userId: '123', role: 'ADMIN' },
          }),
        }),
      } as any;

      const result = rolesGuard.canActivate(mockContext);
      expect(result).toBe(true);
    });
  });
});
