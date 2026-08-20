import {
  Injectable,
  Inject,
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { ClientProxy } from '@nestjs/microservices';
import { firstValueFrom } from 'rxjs';
import { timeout } from 'rxjs/operators';
import { Task, TaskStatus } from './entities/task.entity';
import { CreateTaskDto } from './dto/create-task.dto';
import { PaginationTasksDto } from './dto/pagination-tasks.dto';

@Injectable()
export class TasksService {
  constructor(
    @InjectRepository(Task)
    private readonly tasksRepository: Repository<Task>,
    @Inject('USER_SERVICE')
    private readonly userClient: ClientProxy,
    @Inject('NOTIFICATION_SERVICE')
    private readonly notificationClient: ClientProxy,
    private readonly dataSource: DataSource,
  ) {}

  async create(createTaskDto: CreateTaskDto, authenticatedUser: any): Promise<Task> {
    const { title, description, assignedUserId } = createTaskDto;

    // 1. Verify user exists via RabbitMQ RPC first (VERIFY FIRST)
    await this.verifyUserExists(assignedUserId);

    // 2. Perform write inside a local transaction (SAVE SECOND)
    return this.dataSource.transaction(async (manager) => {
      const task = manager.create(Task, {
        title,
        description,
        assignedUserId,
        status: TaskStatus.TODO,
      });
      return manager.save(task);
    });
  }

  async findById(id: string): Promise<Task> {
    const task = await this.tasksRepository.findOne({ where: { id } });
    if (!task) {
      throw new NotFoundException(`Task with ID ${id} not found`);
    }
    return task;
  }

  async findAll(paginationTasksDto: PaginationTasksDto) {
    const { page = 1, limit = 10, status, assignedUserId } = paginationTasksDto;
    const skip = (page - 1) * limit;

    const queryBuilder = this.tasksRepository.createQueryBuilder('task');

    if (status) {
      queryBuilder.andWhere('task.status = :status', { status });
    }

    if (assignedUserId) {
      queryBuilder.andWhere('task.assignedUserId = :assignedUserId', { assignedUserId });
    }

    queryBuilder
      .orderBy('task.createdAt', 'DESC')
      .skip(skip)
      .take(limit);

    const [tasks, total] = await queryBuilder.getManyAndCount();
    const totalPages = Math.ceil(total / limit);

    return {
      data: tasks,
      page,
      limit,
      total,
      totalPages,
    };
  }

  async updateStatus(id: string, status: TaskStatus, authenticatedUser: any): Promise<Task> {
    return this.dataSource.transaction(async (manager) => {
      const task = await manager.findOne(Task, { where: { id } });
      if (!task) {
        throw new NotFoundException(`Task with ID ${id} not found`);
      }

      const previousStatus = task.status;
      task.status = status;

      const updatedTask = await manager.save(task);

      // Only publish event if status transitioned to DONE and wasn't already DONE
      if (status === TaskStatus.DONE && previousStatus !== TaskStatus.DONE) {
        this.publishTaskCompleted(updatedTask, authenticatedUser.userId);
      }

      return updatedTask;
    });
  }

  async reassign(id: string, assignedUserId: string): Promise<Task> {
    // 1. Verify target user exists
    await this.verifyUserExists(assignedUserId);

    // 2. Perform reassignment inside a local transaction
    return this.dataSource.transaction(async (manager) => {
      const task = await manager.findOne(Task, { where: { id } });
      if (!task) {
        throw new NotFoundException(`Task with ID ${id} not found`);
      }

      task.assignedUserId = assignedUserId;
      return manager.save(task);
    });
  }

  async remove(id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const task = await manager.findOne(Task, { where: { id } });
      if (!task) {
        throw new NotFoundException(`Task with ID ${id} not found`);
      }
      await manager.remove(task);
    });
  }

  private async verifyUserExists(userId: string): Promise<void> {
    try {
      const response = await firstValueFrom(
        this.userClient
          .send<{ exists: boolean; user?: { id: string; role: string } }>('user.verify', { userId })
          .pipe(timeout(4000)),
      );

      if (!response || !response.exists) {
        throw new BadRequestException(`Assigned user with ID ${userId} does not exist`);
      }
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      if (error.name === 'TimeoutError' || error.message?.includes('Timeout')) {
        throw new ServiceUnavailableException(
          'User verification timed out. User Service may be offline.',
        );
      }
      throw new ServiceUnavailableException(
        'User Service is temporarily unavailable via message broker.',
      );
    }
  }

  private publishTaskCompleted(task: Task, completedByUserId: string): void {
    const payload = {
      taskId: task.id,
      assignedUserId: task.assignedUserId,
      title: task.title,
      completedBy: completedByUserId,
      eventId: `${task.id}-${Date.now()}`, // Unique event ID for idempotency tracking
    };
    
    this.notificationClient.emit('task.completed', payload);
  }
}
