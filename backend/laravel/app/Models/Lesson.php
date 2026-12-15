<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Lesson extends Model
{
    public function resolveRouteBinding($value, $field = null): ?self
    {
        abort_if(filter_var($value, FILTER_VALIDATE_INT) === false, 404);

        return parent::resolveRouteBinding($value, $field);
    }

    protected function casts(): array
    {
        return [
            'progress' => 'array',
            'version' => 'integer',
        ];
    }
}
