<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Lesson extends Model
{
    public function resolveRouteBinding($value, $field = null): ?self
    {
        abort_if(filter_var($value, FILTER_VALIDATE_INT) === false, 404);

        return request()->user()?->lessons()->where($field ?? $this->getRouteKeyName(), $value)->first();
    }

    protected function casts(): array
    {
        return [
            'progress' => 'array',
            'version' => 'integer',
        ];
    }
}
