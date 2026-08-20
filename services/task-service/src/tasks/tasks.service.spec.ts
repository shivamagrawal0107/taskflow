import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { Repository, DataSource } from 'typeorm';
import { of } from 'rxjs';
import { TasksService } from './tasks.service';
import { Task } from './entities/task.entity';

describe('TasksService', () => {
  let tasksService: TasksService;
  let tasksRepository: jest.Mocked<Repository<Task>>;
  let userClient: jest.Mocked<ClientProxy>;

  beforeEach(async () => {
    const mockRepository = {
      findOne: jest.fn(),
    };

    const mockUserClient = {
      send: jest.fn(),
    };

    const mockNotificationClient = {
      emit: jest.fn(),
    };

    const mockEntityManager = {
      create: jest.fn(),
      save: jest.fn(),
    };

    const mockDataSource = {
      transaction: jest.fn((cb) => cb(mockEntityManager)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TasksService,
        { provide: getRepositoryToken(Task), useValue: mockRepository },
        { provide: 'USER_SERVICE', useValue: mockUserClient },
        { provide: 'NOTIFICATION_SERVICE', useValue: mockNotificationClient },
        { provide: DataSource, useValue: mockDataSource },
      ],
    }).compile();

    tasksService = module.get<TasksService>(TasksService);
    tasksRepository = module.get(getRepositoryToken(Task));
    userClient = module.get('USER_SERVICE');
  });

  describe('create', () => {
    it('should throw BadRequestException when target assignedUserId does not exist', async () => {
      // Mock RabbitMQ userClient to return exists: false
      userClient.send.mockReturnValue(of({ exists: false }));

      const createTaskDto = {
        title: 'Build auth pipeline',
        description: 'Verify login flow works',
        assignedUserId: 'non-existent-user-uuid',
      };

      const authenticatedUser = {
        userId: 'admin-uuid',
        role: 'ADMIN',
      };

      await expect(
        tasksService.create(createTaskDto, authenticatedUser),
      ).rejects.toThrow(BadRequestException);

      expect(userClient.send).toHaveBeenCalledWith('user.verify', {
        userId: 'non-existent-user-uuid',
      });
    });
  });
});
