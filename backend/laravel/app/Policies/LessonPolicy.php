<?php

namespace App\Policies;

use App\Models\Lesson;
use App\Models\User;
use Illuminate\Auth\Access\Response;

class LessonPolicy
{
    public function manage(User $user, Lesson $lesson): Response
    {
        return $lesson->user_id === $user->id
            ? Response::allow()
            : Response::denyAsNotFound();
    }
}
