import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { TasksService } from './tasks.service';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskStatusDto } from './dto/update-task-status.dto';
import { AssignTaskDto } from './dto/assign-task.dto';
import { PaginationTasksDto } from './dto/pagination-tasks.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { GetUser } from '../auth/decorators/get-user.decorator';

@ApiTags('tasks')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('tasks')
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a new task' })
  @ApiResponse({ status: 201, description: 'Task successfully created' })
  @ApiResponse({ status: 400, description: 'Assigned user does not exist or validation error' })
  @ApiResponse({ status: 401, description: 'Unauthorized access token' })
  @ApiResponse({ status: 503, description: 'User Service is offline' })
  async create(@Body() createTaskDto: CreateTaskDto, @GetUser() user: any) {
    return this.tasksService.create(createTaskDto, user);
  }

  @Get()
  @ApiOperation({ summary: 'List tasks with optional pagination and filtering' })
  @ApiResponse({ status: 200, description: 'Returns paginated task list' })
  @ApiResponse({ status: 401, description: 'Unauthorized access token' })
  async findAll(@Query() paginationTasksDto: PaginationTasksDto) {
    return this.tasksService.findAll(paginationTasksDto);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get task details by ID' })
  @ApiResponse({ status: 200, description: 'Returns task details' })
  @ApiResponse({ status: 401, description: 'Unauthorized access token' })
  @ApiResponse({ status: 404, description: 'Task not found' })
  async findOne(@Param('id') id: string) {
    return this.tasksService.findById(id);
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Update status of a task' })
  @ApiResponse({ status: 200, description: 'Task status updated. Triggers completion event if status becomes DONE.' })
  @ApiResponse({ status: 401, description: 'Unauthorized access token' })
  @ApiResponse({ status: 404, description: 'Task not found' })
  async updateStatus(
    @Param('id') id: string,
    @Body() updateTaskStatusDto: UpdateTaskStatusDto,
    @GetUser() user: any,
  ) {
    return this.tasksService.updateStatus(id, updateTaskStatusDto.status, user);
  }

  @Roles('ADMIN')
  @Patch(':id/assign')
  @ApiOperation({ summary: 'Reassign task to a different user (Admin only)' })
  @ApiResponse({ status: 200, description: 'Task successfully reassigned' })
  @ApiResponse({ status: 400, description: 'Assigned user does not exist or validation error' })
  @ApiResponse({ status: 401, description: 'Unauthorized access token' })
  @ApiResponse({ status: 403, description: 'Forbidden - User must be an Admin' })
  @ApiResponse({ status: 404, description: 'Task not found' })
  @ApiResponse({ status: 503, description: 'User Service is offline' })
  async reassign(@Param('id') id: string, @Body() assignTaskDto: AssignTaskDto) {
    return this.tasksService.reassign(id, assignTaskDto.assignedUserId);
  }

  @Roles('ADMIN')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a task by ID (Admin only)' })
  @ApiResponse({ status: 204, description: 'Task successfully deleted' })
  @ApiResponse({ status: 401, description: 'Unauthorized access token' })
  @ApiResponse({ status: 403, description: 'Forbidden - User must be an Admin' })
  @ApiResponse({ status: 404, description: 'Task not found' })
  async remove(@Param('id') id: string) {
    return this.tasksService.remove(id);
  }
}
