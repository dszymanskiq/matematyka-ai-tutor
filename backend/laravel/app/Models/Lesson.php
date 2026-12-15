<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Lesson extends Model
{
    protected function casts(): array
    {
        return [
            'progress' => 'array',
            'version' => 'integer',
        ];
    }
}
